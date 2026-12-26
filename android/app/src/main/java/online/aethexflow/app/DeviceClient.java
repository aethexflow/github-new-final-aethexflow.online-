package online.aethexflow.app;
import org.json.*;
import java.security.*;
import java.util.*;
import java.nio.charset.StandardCharsets;
import java.io.*;
import org.bouncycastle.crypto.params.Ed25519PrivateKeyParameters;
import org.bouncycastle.crypto.signers.Ed25519Signer;

/** Same enrollment and signed request protocol as Aethi Desktop. */
final class DeviceClient {
 private final SecureStore store;final String origin;private JSONObject credentials;
 DeviceClient(SecureStore store,String origin)throws Exception{this.store=store;this.origin=origin;credentials=new JSONObject(store.get(key(),"{}"));}
 private String key(){return "paired."+origin;}
 boolean paired(){return credentials.has("deviceId");}
 String deviceId(){return credentials.optString("deviceId");}
 String userId(){return credentials.optString("userId");}
 private static byte[] bytes(String value){byte[] b=new byte[value.length()/2];for(int i=0;i<b.length;i++)b[i]=(byte)Integer.parseInt(value.substring(i*2,i*2+2),16);return b;}
 static String hex(byte[] b){StringBuilder s=new StringBuilder();for(byte v:b)s.append(String.format(Locale.ROOT,"%02x",v&255));return s.toString();}
 static String hash(byte[] b)throws Exception{return hex(MessageDigest.getInstance("SHA-256").digest(b));}
 static String proofText(String method,String path,String device,String ts,String nonce,byte[] body)throws Exception{return String.join("\n",method,path,device,ts,nonce,hash(body));}
 private static String random(int n){byte[] b=new byte[n];new SecureRandom().nextBytes(b);return hex(b);}
 void pair(String cookie)throws Exception{
  JSONObject a=Api.request(origin,"/api/v1/account/me",null,cookie).optJSONObject("account");if(a==null)throw new IOException("Sign in through Account first.");
  JSONObject grant=Api.request(origin,"/api/v1/account/device-grant",Api.obj(),cookie);
  String hardware=store.get("phone-installation-hash",null);if(hardware==null){hardware=random(32);store.put("phone-installation-hash",hardware);}
  Ed25519PrivateKeyParameters key=new Ed25519PrivateKeyParameters(new SecureRandom());
  JSONObject r=Api.request(origin,"/api/v1/aethi/enroll",Api.obj("grant",grant.getString("grant"),"hardwareHash",hardware,"publicKey",hex(key.generatePublicKey().getEncoded())),"");
  if(!a.getString("userId").equals(r.optString("userId")))throw new IOException("Account changed during pairing");
  JSONObject next=Api.obj("deviceId",r.getString("deviceId"),"userId",r.getString("userId"),"userToken",r.getString("userToken"),"hardwareHash",hardware,"privateKey",hex(key.getEncoded()));
  store.put(key(),next.toString());credentials=next;publish();
 }
 void forget(){store.remove(key());credentials=new JSONObject();}
 JSONObject call(String path,JSONObject body)throws Exception{
  if(!paired())throw new IOException("Pair this phone first");
  String p="/api/v1/aethi"+path,ts=Long.toString(System.currentTimeMillis()),nonce=random(16),method=body==null?"GET":"POST";byte[] data=body==null?new byte[0]:body.toString().getBytes(StandardCharsets.UTF_8);
  byte[] message=proofText(method,p,deviceId(),ts,nonce,data).getBytes(StandardCharsets.UTF_8);
  Ed25519Signer signer=new Ed25519Signer();signer.init(true,new Ed25519PrivateKeyParameters(bytes(credentials.getString("privateKey")),0));signer.update(message,0,message.length);
  Map<String,String> headers=new HashMap<>();
  headers.put("X-Aethi-Device",deviceId());headers.put("X-User-Id",userId());headers.put("X-User-Token",credentials.getString("userToken"));headers.put("X-Aethi-Hardware",credentials.getString("hardwareHash"));headers.put("X-Aethi-Time",ts);headers.put("X-Aethi-Nonce",nonce);headers.put("X-Aethi-Signature",hex(signer.generateSignature()));
  return Api.request(origin,p,body,"",headers);
 }
 static JSONArray tools()throws Exception{
  JSONArray a=new JSONArray();String[][] fields={{"make_folder","Create folder on Android phone","path"},{"write_text","Write UTF-8 text to Android phone workspace","path","text"},{"read_text","Read a text file from approved Android phone workspace","path"},{"list_files","List files in Android phone workspace","path"},{"copy_file","Copy a local file","path","target"},{"format_json","Format a JSON file without changing its filename","path"},{"zip_folder","Package an Android workspace folder into a ZIP","path","target"},{"extract_zip","Extract ZIP to a new Android workspace folder","path","target"}};
  for(String[] f:fields){JSONArray args=new JSONArray();for(int i=2;i<f.length;i++)args.put(f[i]);a.put(Api.obj("action",f[0],"description",f[1],"fields",args));}return a;
 }
 void publish()throws Exception{call("/capabilities",Api.obj("tools",tools()));}
 void remember(String id,boolean ok,JSONArray receipts,String summary){store.put(key()+".pending."+deviceId(),Api.obj("taskId",id,"status",ok?"completed":"failed","result",Api.obj("ok",ok,"steps",receipts,"summary",summary)).toString());}
 void recoverPending()throws Exception{String k=key()+".pending."+deviceId(),raw=store.get(k,null);if(raw!=null){call("/tasks/complete",new JSONObject(raw));store.remove(k);}}
 void complete(String id,boolean ok,JSONArray receipts,String summary)throws Exception{call("/tasks/complete",Api.obj("taskId",id,"status",ok?"completed":"failed","result",Api.obj("ok",ok,"steps",receipts,"summary",summary)));}
}
