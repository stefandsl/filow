// Private child-process fixture for the packaged Windows slideshow watcher.
using System;
using System.Diagnostics;
using System.IO;
using System.Threading;

class HomeSlideShow {
    static int Main(string[] args) {
        if (Array.Exists(args, a => a.Contains("PowerPoint.Application") && a.Contains("SlideShowWindows"))) {
            Console.WriteLine("{\"running\":false}");
            string start = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "start-show");
            while (!File.Exists(start)) Thread.Sleep(100);
            Console.WriteLine("{\"running\":true,\"index\":1,\"total\":3,\"title\":\"Test slide\"}");
            return 0;
        }
        // Pass unrelated shell requests through with their original Windows quoting.
        string line = Environment.CommandLine.TrimStart();
        int end = line[0] == '"' ? line.IndexOf('"', 1) + 1 : line.IndexOf(' ');
        string shell = Path.Combine(Environment.SystemDirectory, @"WindowsPowerShell\v1.0\powershell.exe");
        using (Process child = Process.Start(new ProcessStartInfo(shell, end < 0 ? "" : line.Substring(end)) {
            UseShellExecute = false, CreateNoWindow = true
        })) {
            child.WaitForExit();
            return child.ExitCode;
        }
    }
}
