using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using System.IO;
class FolioWindow {
 delegate bool Callback(IntPtr h,IntPtr l);
 [DllImport("user32.dll")] static extern bool EnumWindows(Callback cb,IntPtr l);
 [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h,System.Text.StringBuilder s,int n);
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out int pid);
 [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h,int mode);
 [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h,IntPtr z,int x,int y,int w,int height,uint flags);
 [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr ctx);
 [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr h);
 static IntPtr Find(){
 IntPtr result=IntPtr.Zero;
 EnumWindows(delegate(IntPtr h,IntPtr l){
 if(!IsWindowVisible(h))return true;
 var s=new System.Text.StringBuilder(256);GetWindowText(h,s,256);
 if(s.ToString()!="Folio")return true;
 int pid;GetWindowThreadProcessId(h,out pid);
 try{if(Process.GetProcessById(pid).ProcessName=="msedge"){result=h;return false;}}catch{}
 return true;
 },IntPtr.Zero);return result;
 }
 static void Main(){
 SetThreadDpiAwarenessContext(new IntPtr(-4));
 var h=Find();
 if(h==IntPtr.Zero){
 string edge=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),@"Microsoft\Edge\Application\msedge.exe");
 if(!File.Exists(edge))edge=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),@"Microsoft\Edge\Application\msedge.exe");
 if(!File.Exists(edge)){Process.Start("http://127.0.0.1:18420/");return;}
 Process.Start(edge,"--app=http://127.0.0.1:18420/ --window-size=1460,920");
 for(int i=0;i<150&&h==IntPtr.Zero;i++){Thread.Sleep(100);h=Find();}
 if(h==IntPtr.Zero)return;
 Thread.Sleep(220);
 }
 ShowWindow(h,9);
 var r=Screen.FromHandle(h).WorkingArea;
 int w=(int)Math.Min(1460*GetDpiForWindow(h)/96.0,Math.Min(r.Width*.94,r.Height*.85*1.587));
 int height=(int)Math.Round(w/1.587);
 SetWindowPos(h,IntPtr.Zero,r.Left+(r.Width-w)/2,r.Top+(r.Height-height)/2,w,height,4);
 SetForegroundWindow(h);
 }
}
