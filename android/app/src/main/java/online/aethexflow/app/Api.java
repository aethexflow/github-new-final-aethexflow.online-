package online.aethexflow.app;

import android.content.Context;
import android.webkit.CookieManager;
import org.json.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/** Public-origin-only client, using the exact HttpOnly browser session issued by the new Worker. */
final class Api {
 static String origin(Context c) {
  String value=c.getSharedPreferences("connection",0).getString("public_origin", BuildConfig.PUBLIC_ORIGIN);
  try{return normalize(value);}catch(Exception e){return "";}
 }
 static String normalize(String value) throws IOException {
  try {
   String v=value.trim();if(!v.contains("://"))v="https://"+v;
   URI u=new URI(v);String host=u.getHost();
   if(!"https".equalsIgnoreCase(u.getScheme())||host==null||u.getUserInfo()!=null||u.getPort()!=-1||u.getQuery()!=null||u.getFragment()!=null||!(u.getPath().isEmpty()||"/".equals(u.getPath())))throw new Exception();
   host=host.toLowerCase(Locale.ROOT);
   if(!host.contains(".")||host.matches("[0-9.]+")||host.startsWith("admin.")||host.startsWith("owner.")||host.contains("next-admin")||host.contains("owner-panel"))throw new Exception();
   return "https://"+host;
  } catch(Exception e){throw new IOException("Enter the deployed public HTTPS host, not an owner/admin host.");}
 }
 static String cookies(String origin){String cookie=CookieManager.getInstance().getCookie(origin);return cookie==null?"":cookie;}
 static boolean sameOrigin(String origin,String address){try{URI u=new URI(address);return "https".equals(u.getScheme())&&u.getUserInfo()==null&&u.getPort()==-1&&origin.equals("https://"+u.getHost().toLowerCase(Locale.ROOT));}catch(Exception e){return false;}}
 static boolean publicPath(String url){try{String p=new URI(url).getPath();return p!=null&&!p.startsWith("/owner")&&!p.startsWith("/api/admin")&&!p.startsWith("/api/private")&&!p.startsWith("/api/staff");}catch(Exception e){return false;}}
 static JSONObject obj(Object... pairs){JSONObject j=new JSONObject();try{for(int i=0;i<pairs.length;i+=2)j.put((String)pairs[i],pairs[i+1]);}catch(JSONException e){throw new IllegalArgumentException(e);}return j;}
 static JSONObject request(String origin,String path,JSONObject body,String cookie)throws Exception {return request(origin,path,body,cookie,java.util.Collections.emptyMap());}
 static JSONObject request(String origin,String path,JSONObject body,String cookie,java.util.Map<String,String> headers)throws Exception {
  if(origin.isEmpty()||!path.startsWith("/api/v1/")||!publicPath(origin+path))throw new IOException("Configure a public workspace first.");
  URL url=new URL(origin+path);if(!sameOrigin(origin,url.toString()))throw new IOException("Unexpected request origin.");
  HttpURLConnection c=(HttpURLConnection)url.openConnection();
  try {
   c.setInstanceFollowRedirects(false);c.setUseCaches(false);c.setConnectTimeout(20000);c.setReadTimeout(120000);
   c.setRequestProperty("Accept","application/json");c.setRequestProperty("Origin",origin);
   if(cookie!=null&&!cookie.isEmpty())c.setRequestProperty("Cookie",cookie);
   for(java.util.Map.Entry<String,String> h:headers.entrySet())c.setRequestProperty(h.getKey(),h.getValue());
   if(body!=null){c.setRequestMethod("POST");c.setDoOutput(true);c.setRequestProperty("Content-Type","application/json; charset=utf-8");byte[] bytes=body.toString().getBytes(StandardCharsets.UTF_8);c.setFixedLengthStreamingMode(bytes.length);try(OutputStream out=c.getOutputStream()){out.write(bytes);}}
   int status=c.getResponseCode();
   InputStream stream=status>=200&&status<300?c.getInputStream():c.getErrorStream();
   if(stream==null)throw new IOException("HTTP "+status);
   JSONObject response;
   try(InputStream in=stream;ByteArrayOutputStream data=new ByteArrayOutputStream()){byte[] b=new byte[16384];int n;while((n=in.read(b))!=-1)data.write(b,0,n);response=new JSONObject(data.toString("UTF-8"));}
   if(status<200||status>=300||!response.optBoolean("ok"))throw new IOException(response.optString("error","HTTP "+status));
   return response;
  } finally {c.disconnect();}
 }
 static String query(String value)throws Exception{return URLEncoder.encode(value,"UTF-8");}
}
