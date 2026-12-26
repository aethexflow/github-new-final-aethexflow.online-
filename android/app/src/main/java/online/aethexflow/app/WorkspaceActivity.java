package online.aethexflow.app;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.webkit.*;
import android.webkit.CookieManager;
import android.widget.*;
import org.json.*;
import java.io.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.*;

/** Reuses the canonical mobile-responsive workspace, not the owner asset bundle. */
public final class WorkspaceActivity extends Activity {
 private WebView web;private TextView title;private ProgressBar progress;private String origin;
 private ValueCallback<Uri[]> picker;private PermissionRequest microphone;
 private final ExecutorService io=Executors.newSingleThreadExecutor();private final Handler ui=new Handler(Looper.getMainLooper());
 private static final int OPEN=50,SAVE=51,MIC=52;private boolean account,downloadBusy;
 private File temp;private String remoteUrl,remoteCookie,remoteAgent,blobKey;
 private long blobOffset,blobSize;private OutputStream blobOutput;
 @Override public void onCreate(Bundle state){
  super.onCreate(state);origin=Api.origin(this);if(origin.isEmpty()){finish();return;}
  account=getIntent().getBooleanExtra("account",false);
  LinearLayout root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setBackgroundColor(0xff11131a);
  if(Build.VERSION.SDK_INT>=30){getWindow().setDecorFitsSystemWindows(false);root.setOnApplyWindowInsetsListener((v,i)->{android.graphics.Insets bars=i.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());android.graphics.Insets ime=i.getInsets(WindowInsets.Type.ime());v.setPadding(bars.left,bars.top,bars.right,Math.max(bars.bottom,ime.bottom));return i;});}
  LinearLayout bar=new LinearLayout(this);bar.setGravity(Gravity.CENTER_VERTICAL);bar.setPadding(dp(6),0,dp(6),0);
  Button back=new Button(this);back.setText("‹");back.setContentDescription("Back");back.setOnClickListener(v->finish());bar.addView(back,new LinearLayout.LayoutParams(dp(52),dp(52)));
  title=new TextView(this);title.setText("AethexFlow");title.setTextSize(19);title.setTextColor(0xffffffff);title.setGravity(Gravity.CENTER_VERTICAL);bar.addView(title,new LinearLayout.LayoutParams(0,dp(52),1));
  Button refresh=new Button(this);refresh.setText("↻");refresh.setContentDescription("Reload workspace");refresh.setOnClickListener(v->web.reload());bar.addView(refresh,new LinearLayout.LayoutParams(dp(52),dp(52)));root.addView(bar);
  progress=new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);root.addView(progress,new LinearLayout.LayoutParams(-1,dp(3)));
  web=new WebView(this);root.addView(web,new LinearLayout.LayoutParams(-1,0,1));setContentView(root);root.requestApplyInsets();
  if(getSharedPreferences("workspace",0).getBoolean("privateScreen",false))getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
  WebSettings settings=web.getSettings();settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(true);settings.setAllowFileAccess(false);settings.setAllowContentAccess(true);settings.setAllowFileAccessFromFileURLs(false);settings.setAllowUniversalAccessFromFileURLs(false);settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);settings.setSafeBrowsingEnabled(true);settings.setJavaScriptCanOpenWindowsAutomatically(false);settings.setSupportMultipleWindows(false);settings.setMediaPlaybackRequiresUserGesture(true);
  CookieManager.getInstance().setAcceptCookie(true);CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
  web.setWebViewClient(new WebViewClient(){
   @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest request){
    if(!request.isForMainFrame())return false;String url=request.getUrl().toString();
    if(Api.sameOrigin(origin,url)&&Api.publicPath(url))return false;
    if(Api.sameOrigin(origin,url)){toast("Owner/admin access is not available in the buyer app.");return true;}
    if("https".equals(request.getUrl().getScheme())){try{startActivity(new Intent(Intent.ACTION_VIEW,request.getUrl()));}catch(Exception e){toast("No external browser");}}return true;
   }
   @Override public void onPageStarted(WebView v,String url,android.graphics.Bitmap icon){if(!Api.sameOrigin(origin,url)||!Api.publicPath(url)){v.stopLoading();toast("Blocked unexpected workspace address");}}
   @Override public void onPageFinished(WebView v,String url){if(!trusted())return;CookieManager.getInstance().flush();
    v.evaluateJavascript("(function(){if(window.__afxWrapped)return;window.__afxWrapped=true;window.__afxNames={};var old=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(this.href.startsWith('blob:')&&this.download)window.__afxNames[this.href]=this.download;return old.apply(this,arguments)}})()",null);
    if(account){account=false;v.evaluateJavascript("(function openAccount(){let b=document.getElementById('accountBtn');if(b)b.click();else setTimeout(openAccount,100)})()",null);}
   }
   @Override public void onReceivedSslError(WebView v,SslErrorHandler h,android.net.http.SslError e){h.cancel();toast("Secure connection failed.");}
   @Override public void onReceivedError(WebView v,WebResourceRequest r,WebResourceError error){if(r.isForMainFrame())toast("Workspace unavailable. Check the public host and your connection.");}
  });
  web.setWebChromeClient(new WebChromeClient(){
   @Override public void onProgressChanged(WebView v,int value){progress.setProgress(value);progress.setVisibility(value==100?View.GONE:View.VISIBLE);}
   @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> result,FileChooserParams params){
    if(!trusted())return false;if(picker!=null)picker.onReceiveValue(null);picker=result;
    Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType("*/*");i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,params.getMode()==FileChooserParams.MODE_OPEN_MULTIPLE);
    ArrayList<String> accepted=new ArrayList<>();for(String type:params.getAcceptTypes())for(String t:type.split(","))if(t.contains("/"))accepted.add(t.trim());if(!accepted.isEmpty())i.putExtra(Intent.EXTRA_MIME_TYPES,accepted.toArray(new String[0]));
    try{startActivityForResult(i,OPEN);return true;}catch(Exception e){picker.onReceiveValue(null);picker=null;return false;}
   }
   @Override public void onPermissionRequest(PermissionRequest request){
    if(!trusted()||!Api.sameOrigin(origin,request.getOrigin().toString())||!Arrays.equals(request.getResources(),new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE})){request.deny();return;}
    new AlertDialog.Builder(WorkspaceActivity.this).setTitle("Allow microphone?").setMessage("Share microphone audio with the connected workspace only while you use its voice feature.").setNegativeButton("Deny",(d,w)->request.deny()).setOnCancelListener(d->request.deny()).setPositiveButton("Allow",(d,w)->{if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED)request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});else{microphone=request;requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},MIC);}}).show();
   }
   @Override public void onPermissionRequestCanceled(PermissionRequest request){if(microphone==request)microphone=null;}
  });
  web.setDownloadListener((url,agent,disposition,mime,length)->download(url,agent,disposition,mime));
  if(state!=null&&web.restoreState(state)!=null)return;
  String route=getIntent().getStringExtra("route");if(route==null||!route.matches("/[a-z0-9-]*"))route="/chat";web.loadUrl(origin+route);
 }
 private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
 private boolean trusted(){return web!=null&&Api.sameOrigin(origin,web.getUrl())&&Api.publicPath(web.getUrl());}
 private void toast(String text){Toast.makeText(this,text,Toast.LENGTH_LONG).show();}
 @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results){super.onRequestPermissionsResult(code,permissions,results);if(code==MIC&&microphone!=null){PermissionRequest request=microphone;microphone=null;if(trusted()&&results.length>0&&results[0]==PackageManager.PERMISSION_GRANTED)request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});else request.deny();}}
 private void download(String url,String agent,String disposition,String mime){
  if(!trusted()||downloadBusy){toast("Wait for the current export or use the public workspace.");return;}
  if(url.startsWith("blob:"+origin+"/")){downloadBusy=true;blobKey="afx"+UUID.randomUUID().toString().replace("-","");String key=JSONObject.quote(blobKey),src=JSONObject.quote(url);
   web.evaluateJavascript("(function(){let k="+key+",u="+src+";window[k]={};fetch(u).then(r=>r.blob()).then(b=>{window[k]={blob:b,size:b.size,type:b.type,name:(window.__afxNames||{})[u]||''}}).catch(()=>{window[k]={error:true}});})()",v->waitBlob(0,mime,URLUtil.guessFileName(url,disposition,mime)));return;
  }
  if(!Api.sameOrigin(origin,url)||!Api.publicPath(url)){toast("Only authorized public-workspace downloads are supported.");return;}
  downloadBusy=true;remoteUrl=url;remoteCookie=Api.cookies(origin);remoteAgent=agent;chooseSave(mime,URLUtil.guessFileName(url,disposition,mime));
 }
 private void waitBlob(int attempt,String mime,String name){
  if(!trusted()||attempt>300){failDownload("File export unavailable");return;}
  String key=JSONObject.quote(blobKey);
  web.evaluateJavascript("JSON.stringify((()=>{let x=window["+key+"]||{};return {ready:!!x.blob,error:!!x.error,size:x.size,type:x.type,name:x.name}})())",raw->{
   try{JSONObject meta=new JSONObject((String)new JSONTokener(raw).nextValue());if(meta.optBoolean("error"))throw new IOException("Unable to read generated file");if(!meta.optBoolean("ready")){ui.postDelayed(()->waitBlob(attempt+1,mime,name),100);return;}
    blobSize=meta.getLong("size");blobOffset=0;temp=File.createTempFile("afx-blob-",".tmp",getCacheDir());blobOutput=new BufferedOutputStream(new FileOutputStream(temp));String file=meta.optString("name");String type=meta.optString("type");readBlob(type.isEmpty()?mime:type,file.isEmpty()?name:file);
   }catch(Exception e){failDownload("Generated file could not be exported");}
  });
 }
 private void readBlob(String mime,String name){
  if(!trusted()){failDownload("Export interrupted");return;}
  if(blobOffset>=blobSize){try{blobOutput.close();blobOutput=null;web.evaluateJavascript("delete window["+JSONObject.quote(blobKey)+"]",null);blobKey=null;chooseSave(mime,name);}catch(Exception e){failDownload("Could not prepare exported file");}return;}
  String key=JSONObject.quote(blobKey);long start=blobOffset,end=Math.min(blobSize,start+65536);
  String js="(function(){let x=window["+key+"];x.chunk=null;let r=new FileReader();r.onload=()=>x.chunk=r.result.split(',')[1];r.onerror=()=>x.chunk='ERROR';r.readAsDataURL(x.blob.slice("+start+","+end+"));})()";
  web.evaluateJavascript(js,v->pollChunk(0,mime,name,end));
 }
 private void pollChunk(int n,String mime,String name,long end){
  if(!trusted()||n>200){failDownload("Export interrupted");return;}
  web.evaluateJavascript("window["+JSONObject.quote(blobKey)+"]?.chunk||null",raw->{
   if("null".equals(raw)){ui.postDelayed(()->pollChunk(n+1,mime,name,end),25);return;}
   try{Object value=new JSONTokener(raw).nextValue();if(!(value instanceof String)||"ERROR".equals(value))throw new IOException();byte[] bytes=android.util.Base64.decode((String)value,android.util.Base64.DEFAULT);if(bytes.length!=end-blobOffset)throw new IOException();blobOutput.write(bytes);blobOffset=end;readBlob(mime,name);}catch(Exception e){failDownload("Unable to complete file export");}
  });
 }
 private void chooseSave(String mime,String name){Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType(mime==null||mime.isEmpty()?"application/octet-stream":mime);i.putExtra(Intent.EXTRA_TITLE,new File(name==null?"aethexflow-export":name).getName());try{startActivityForResult(i,SAVE);}catch(Exception e){failDownload("No file picker available");}}
 private void failDownload(String reason){try{if(blobOutput!=null)blobOutput.close();}catch(Exception ignored){}blobOutput=null;if(temp!=null)temp.delete();temp=null;remoteUrl=null;remoteCookie=null;remoteAgent=null;blobKey=null;downloadBusy=false;toast(reason);}
 @Override protected void onActivityResult(int code,int result,Intent data){
  super.onActivityResult(code,result,data);
  if(code==OPEN&&picker!=null){ValueCallback<Uri[]> p=picker;picker=null;ArrayList<Uri> values=new ArrayList<>();if(result==RESULT_OK&&data!=null){if(data.getClipData()!=null)for(int i=0;i<data.getClipData().getItemCount();i++)values.add(data.getClipData().getItemAt(i).getUri());else if(data.getData()!=null)values.add(data.getData());}p.onReceiveValue(values.isEmpty()?null:values.toArray(new Uri[0]));}
  if(code==SAVE){if(result!=RESULT_OK||data==null||data.getData()==null){failDownload("Export cancelled");return;}
   Uri dest=data.getData();File source=temp;String url=remoteUrl,cookie=remoteCookie,agent=remoteAgent;
   io.execute(()->{HttpURLConnection c=null;try{
    InputStream stream;if(source!=null)stream=new FileInputStream(source);else{if(!Api.sameOrigin(origin,url)||!Api.publicPath(url))throw new IOException("Invalid file address");c=(HttpURLConnection)new URL(url).openConnection();c.setInstanceFollowRedirects(false);c.setConnectTimeout(20000);c.setReadTimeout(120000);c.setRequestProperty("Cookie",cookie);if(agent!=null)c.setRequestProperty("User-Agent",agent);int status=c.getResponseCode();if(status!=200)throw new IOException(status==403?"Owner download permission required":"Download failed: HTTP "+status);stream=c.getInputStream();}
    try(InputStream in=stream;OutputStream out=getContentResolver().openOutputStream(dest)){if(out==null)throw new IOException("Cannot save file");LocalRecipes.copy(in,out);}runOnUiThread(()->failDownload("File saved"));
   }catch(Exception e){runOnUiThread(()->failDownload(e.getMessage()));}finally{if(c!=null)c.disconnect();}});
  }
 }
 @Override protected void onSaveInstanceState(Bundle out){super.onSaveInstanceState(out);web.saveState(out);}
 @Override public void onBackPressed(){if(web.canGoBack())web.goBack();else finish();}
 @Override protected void onPause(){CookieManager.getInstance().flush();super.onPause();}
 @Override protected void onDestroy(){ui.removeCallbacksAndMessages(null);if(picker!=null)picker.onReceiveValue(null);if(microphone!=null)microphone.deny();if(blobOutput!=null)try{blobOutput.close();}catch(Exception ignored){}if(temp!=null)temp.delete();web.destroy();io.shutdownNow();super.onDestroy();}
}
