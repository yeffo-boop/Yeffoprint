using System;
using System.IO;

namespace YeffoPrintStation
{
    /// <summary>station.log next to the app (1 MB, then station.log.old).</summary>
    internal static class Log
    {
        private static readonly object Gate = new object();
        public static event Action<string> Line;

        public static string PathName => System.IO.Path.Combine(App.Dir, "station.log");

        public static void Info(string message) => Write("INFO", message);
        public static void Warn(string message) => Write("WARN", message);
        public static void Error(string message) => Write("ERROR", message);

        private static void Write(string level, string message)
        {
            string line = $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} [{level}] {message}";
            lock (Gate)
            {
                try
                {
                    var info = new FileInfo(PathName);
                    if (info.Exists && info.Length > 1024 * 1024)
                    {
                        File.Copy(PathName, PathName + ".old", true);
                        File.Delete(PathName);
                    }
                    File.AppendAllText(PathName, line + Environment.NewLine);
                }
                catch { }
            }
            try { Line?.Invoke(line); } catch { }
        }
    }
}
