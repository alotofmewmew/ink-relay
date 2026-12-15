// Build with the .NET Framework compiler provided by Windows.
using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

internal sealed class Tray : NativeWindow, IDisposable {
    [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr hwnd,int id,uint mods,uint key);
    [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr hwnd,int id);
    readonly NotifyIcon icon = new NotifyIcon();
    readonly string data;
    readonly bool registered;
    Process server;

    Tray() {
        data = Path.GetFullPath(Environment.GetEnvironmentVariable("INK_RELAY_HOME") ??
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"InkRelay"));
        CreateHandle(new CreateParams());
        registered = RegisterHotKey(Handle,1,0x4003,0x49); // Ctrl+Alt+I, no repeat
    }
    protected override void WndProc(ref Message m) {
        if(m.Msg==0x312) Capture();
        base.WndProc(ref m);
    }
    void Capture() {
        try {
            using(var image=Clipboard.GetImage()){
                if(image==null)throw new Exception("请先用 Win + Shift + S 截图。");
                if((long)image.Width*image.Height>20000000)throw new Exception("截图过大，请缩小范围。");
                string temp=Path.Combine(data,"clipboard.tmp"), target=Path.Combine(data,"incoming.png");
                image.Save(temp,ImageFormat.Png);
                if(new FileInfo(temp).Length>16777216)throw new Exception("截图超过 16 MB。");
                if(File.Exists(target)) File.Replace(temp,target,null);
                else File.Move(temp,target);
            }
            icon.ShowBalloonTip(1200,"Ink Relay","截图已放到画板。",ToolTipIcon.Info);
        } catch(Exception e){icon.ShowBalloonTip(2400,"Ink Relay",e.Message,ToolTipIcon.Warning);}
    }
    void Run(string url, bool background) {
        string root=Directory.GetParent(AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\')).FullName;
        Directory.SetCurrentDirectory(root);
        var start=new ProcessStartInfo("node.exe","server/index.mjs"+(registered?" --hotkey":""));
        start.UseShellExecute=false;
        start.CreateNoWindow=true;
        start.WorkingDirectory=root;
        server=Process.Start(start);
        bool ready=false;
        using(var web=new WebClient()){
            web.Proxy=null;
            for(int n=0;n<60;n++){
                Thread.Sleep(180);
                if(server.HasExited)break;
                try{ if(web.DownloadString(url+"api/info").Contains("\"host\":true")){ready=true;break;} }
                catch(WebException){}
            }
        }
        if(!ready || server.HasExited)throw new Exception("服务启动失败，请检查端口占用或运行 npm start 查看日志。");
        var menu=new ContextMenuStrip();
        menu.Items.Add("打开手绘板",null,delegate{Process.Start(url);});
        if(registered)menu.Items.Add("发送截图    Ctrl+Alt+I",null,delegate{Capture();});
        menu.Items.Add("打开草图目录",null,delegate{Process.Start(data);});
        menu.Items.Add("退出",null,delegate{Application.ExitThread();});
        icon.Icon=SystemIcons.Application;
        icon.Text="Ink Relay";
        icon.ContextMenuStrip=menu;
        icon.DoubleClick+=delegate{Process.Start(url);};
        icon.Visible=true;
        var watch=new System.Windows.Forms.Timer{Interval=2000};
        watch.Tick+=delegate{if(server.HasExited)Application.ExitThread();};
        watch.Start();
        if(!background)Process.Start(url);
        Application.Run();
        watch.Dispose();
    }
    public void Dispose() {
        icon.Dispose();
        if(registered)UnregisterHotKey(Handle,1);
        DestroyHandle();
        if(server!=null){if(!server.HasExited)server.Kill();server.Dispose();}
    }
    [STAThread] static void Main(string[] args) {
        try{
            int port=Int32.Parse(Environment.GetEnvironmentVariable("INK_RELAY_PORT")??"4862");
            string url="http://127.0.0.1:"+port+"/";
            bool first;
            using(var mutex=new Mutex(true,@"Local\InkRelay"+port,out first)){
                bool background=Array.IndexOf(args,"--background")>=0;
                if(!first){if(!background)Process.Start(url);return;}
                using(var app=new Tray())app.Run(url,background);
            }
        }catch(Exception e){MessageBox.Show(e.Message,"Ink Relay");}
    }
}
