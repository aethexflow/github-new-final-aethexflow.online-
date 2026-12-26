package online.aethexflow.app;
import android.content.Context;
import android.content.pm.*;
import android.os.Build;
import org.json.*;
import java.io.*;
import java.net.*;
import java.security.*;
import java.util.*;

/** Downloads only the Android asset from the existing owner-verified release feed.
 * The APK signer and package must match the installed app; Android's installer enforces that again.
 */
final class UpdateClient {
 static JSONObject find(String origin)throws Exception{
  JSONObject meta=Api.request(origin,"/api/v1/aethi/releases/current",null,"");
  JSONObject envelope=meta.optJSONObject("release");if(envelope==null)throw new IOException("No signed owner release published.");
  JSONObject manifest=new JSONObject(new String(android.util.Base64.decode(envelope.getString("payload"),android.util.Base64.DEFAULT),java.nio.charset.StandardCharsets.UTF_8));
  JSONArray assets=manifest.getJSONArray("assets");
  for(int i=0;i<assets.length();i++){JSONObject a=assets.getJSONObject(i);if("aethi-android".equals(a.optString("id"))&&"binary".equals(a.optString("kind"))&&"/api/v1/aethi/releases/artifacts/aethi-android".equals(a.optString("path"))&&a.optString("sha256").matches("[0-9a-f]{64}")&&a.optLong("size")>0)return a;}
  throw new IOException("No Android APK in the signed owner release.");
 }
 static final class Download {final File file;final String version;Download(File f,String v){file=f;version=v;}}
 static Download download(Context context,String origin,JSONObject asset,String cookie)throws Exception{
  File apk=File.createTempFile("aethi-update-",".apk",context.getCacheDir());HttpURLConnection c=null;boolean saved=false;
  try {
   String address=origin+asset.getString("path");if(!Api.sameOrigin(origin,address))throw new IOException("Invalid update origin");
   c=(HttpURLConnection)new URL(address).openConnection();c.setInstanceFollowRedirects(false);c.setConnectTimeout(30000);c.setReadTimeout(120000);c.setRequestProperty("Cookie",cookie);int status=c.getResponseCode();if(status!=200)throw new IOException(status==403?"Owner download permission required":"Update HTTP "+status);
   MessageDigest digest=MessageDigest.getInstance("SHA-256");long count=0,expected=asset.getLong("size");
   try(InputStream in=c.getInputStream();OutputStream out=new FileOutputStream(apk)){byte[] buf=new byte[65536];int n;while((n=in.read(buf))!=-1){if(Thread.currentThread().isInterrupted())throw new InterruptedIOException();count+=n;if(count>expected)throw new IOException("Update size mismatch");digest.update(buf,0,n);out.write(buf,0,n);}}
   if(count!=expected||!DeviceClient.hex(digest.digest()).equals(asset.getString("sha256")))throw new IOException("Update integrity verification failed");
   PackageManager pm=context.getPackageManager();int flags=Build.VERSION.SDK_INT>=28?PackageManager.GET_SIGNING_CERTIFICATES:PackageManager.GET_SIGNATURES;
   PackageInfo candidate=pm.getPackageArchiveInfo(apk.getAbsolutePath(),flags),installed=pm.getPackageInfo(context.getPackageName(),flags);
   if(candidate==null||!context.getPackageName().equals(candidate.packageName))throw new IOException("APK package does not match this app");
   if(!signatures(candidate).equals(signatures(installed))||signatures(candidate).isEmpty())throw new IOException("APK uses a different signing identity. Use the same production signing key.");
   long next=Build.VERSION.SDK_INT>=28?candidate.getLongVersionCode():candidate.versionCode,current=Build.VERSION.SDK_INT>=28?installed.getLongVersionCode():installed.versionCode;
   if(next<=current)throw new IOException("No newer compatible version in the owner release.");
   saved=true;return new Download(apk,candidate.versionName);
  } finally {if(c!=null)c.disconnect();if(!saved)apk.delete();}
 }
 private static SortedSet<String> signatures(PackageInfo p)throws Exception{
  android.content.pm.Signature[] values=Build.VERSION.SDK_INT>=28?(p.signingInfo==null?null:p.signingInfo.getApkContentsSigners()):p.signatures;
  SortedSet<String> hashes=new TreeSet<>();if(values!=null)for(android.content.pm.Signature s:values)hashes.add(DeviceClient.hash(s.toByteArray()));return hashes;
 }
}
