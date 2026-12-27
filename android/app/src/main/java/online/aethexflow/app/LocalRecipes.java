package online.aethexflow.app;

import org.json.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.*;
import java.util.zip.*;

/** No external filesystem or app control; only explicitly imported app-private files. */
final class LocalRecipes {
 static File resolve(File root,String path)throws IOException {
  if(path==null||path.isEmpty()||path.startsWith("/")||path.contains("\\")||path.indexOf('\0')>=0)throw new IOException("Use a relative workspace path");
  File base=root.getCanonicalFile(),file=new File(base,path).getCanonicalFile();
  if(!file.equals(base)&&!file.getPath().startsWith(base.getPath()+File.separator))throw new IOException("Path outside workspace");
  return file;
 }
 static void copy(InputStream in,OutputStream out)throws IOException{byte[] buffer=new byte[65536];int n;while((n=in.read(buffer))!=-1){if(Thread.currentThread().isInterrupted())throw new InterruptedIOException("Stopped");out.write(buffer,0,n);}}
 static JSONArray list(File root)throws Exception {JSONArray a=new JSONArray();scan(root,root,a);return a;}
 private static void scan(File root,File dir,JSONArray arr)throws Exception{
  File[] files=dir.listFiles();if(files==null)return;Arrays.sort(files,Comparator.comparing(File::getName));for(File f:files){String rel=root.toURI().relativize(f.toURI()).getPath();arr.put(Api.obj("path",rel,"type",f.isDirectory()?"folder":"file","bytes",f.isDirectory()?0:f.length()));if(f.isDirectory())scan(root,f,arr);}
 }
 static void zip(File folder,File output)throws IOException{
  if(!folder.isDirectory())throw new IOException("Folder not found");
  File src=folder.getCanonicalFile(),dst=output.getCanonicalFile();
  if(dst.getPath().startsWith(src.getPath()+File.separator))throw new IOException("ZIP output must be outside the source folder");
  File parent=output.getParentFile();if(parent!=null)parent.mkdirs();
  File tmp=File.createTempFile(".afx-", ".zip", parent);
  try{try(ZipOutputStream z=new ZipOutputStream(new FileOutputStream(tmp))){pack(src,src,z);}Files.move(tmp.toPath(),output.toPath(),java.nio.file.StandardCopyOption.REPLACE_EXISTING);}finally{tmp.delete();}
 }
 private static void pack(File root,File dir,ZipOutputStream z)throws IOException{
  File[] children=dir.listFiles();if(children==null)throw new IOException("Cannot list folder");for(File f:children){String name=root.toURI().relativize(f.toURI()).getPath();if(f.isDirectory()){z.putNextEntry(new ZipEntry(name.endsWith("/")?name:name+"/"));z.closeEntry();pack(root,f,z);}else{z.putNextEntry(new ZipEntry(name));try(InputStream in=new FileInputStream(f)){copy(in,z);}z.closeEntry();}}
 }
 private static void extract(File file,File target)throws IOException{
  if(target.exists())throw new IOException("Extract to a new, unused folder");
  File parent=target.getParentFile();if(parent==null)throw new IOException("Invalid target");parent.mkdirs();File staging=Files.createTempDirectory(parent.toPath(),".afx-unzip-").toFile();
  boolean done=false;try{try(ZipInputStream z=new ZipInputStream(new FileInputStream(file))){ZipEntry e;while((e=z.getNextEntry())!=null){File dest=resolve(staging,e.getName());if(dest.equals(staging))throw new IOException("Invalid ZIP entry");if(e.isDirectory()){if(!dest.mkdirs()&&!dest.isDirectory())throw new IOException("Cannot create directory");}else{dest.getParentFile().mkdirs();if(dest.exists())throw new IOException("Duplicate ZIP entry");try(OutputStream out=new FileOutputStream(dest)){copy(z,out);}}z.closeEntry();}}if(!staging.renameTo(target))throw new IOException("Could not commit extracted files");done=true;}finally{if(!done)delete(staging);}
 }
 private static void delete(File f){File[] children=f.listFiles();if(children!=null)for(File child:children)delete(child);f.delete();}
 private static void write(File file,String text)throws IOException{
  File parent=file.getParentFile();if(parent==null||file.isDirectory())throw new IOException("Expected a file");parent.mkdirs();File tmp=File.createTempFile(".afx-",".tmp",parent);
  try{Files.write(tmp.toPath(),text.getBytes(StandardCharsets.UTF_8));Files.move(tmp.toPath(),file.toPath(),java.nio.file.StandardCopyOption.REPLACE_EXISTING);}finally{tmp.delete();}
 }
 static JSONArray run(File root,JSONArray steps)throws Exception{
  JSONArray results=new JSONArray();for(int i=0;i<steps.length();i++){JSONObject s=steps.getJSONObject(i);String action=s.getString("action");
   try{File p=resolve(root,s.getString("path"));Object result;
    switch(action){
     case "make_folder":if(!p.mkdirs()&&!p.isDirectory())throw new IOException("Unable to create folder");result="Created";break;
     case "write_text":write(p,s.getString("text"));result="Written";break;
     case "read_text":result=new String(Files.readAllBytes(p.toPath()),StandardCharsets.UTF_8);break;
     case "list_files":if(!p.isDirectory())throw new IOException("Folder not found");result=list(p);break;
     case "copy_file":{File dest=resolve(root,s.getString("target"));if(dest.equals(p)||dest.equals(root.getCanonicalFile()))throw new IOException("Invalid target");dest.getParentFile().mkdirs();Files.copy(p.toPath(),dest.toPath(),java.nio.file.StandardCopyOption.REPLACE_EXISTING);result="Copied";break;}
     case "format_json":{String raw=new String(Files.readAllBytes(p.toPath()),StandardCharsets.UTF_8);Object parsed=new JSONTokener(raw).nextValue();String formatted=parsed instanceof JSONObject?((JSONObject)parsed).toString(2):parsed instanceof JSONArray?((JSONArray)parsed).toString(2):raw.trim();write(p,formatted);result="Formatted";break;}
     case "zip_folder":zip(p,resolve(root,s.getString("target")));result="ZIP created";break;
     case "extract_zip":extract(p,resolve(root,s.getString("target")));result="Extracted";break;
     default:throw new IOException("Unsupported action: "+action);
    }results.put(Api.obj("step",i+1,"action",action,"ok",true,"result",result));
   }catch(Exception e){results.put(Api.obj("step",i+1,"action",action,"ok",false,"error",e.getMessage()));break;}
  }return results;
 }
}
