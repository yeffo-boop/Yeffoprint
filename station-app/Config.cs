using System;
using System.Collections.Generic;
using System.IO;

namespace YeffoPrintStation
{
    /// <summary>
    /// station.json next to the app: the site, the station key (from the
    /// Print station page) and this computer's own scanner choice. Every
    /// other setting lives on the site. Same file the PowerShell station used.
    /// </summary>
    internal sealed class Config
    {
        public string Site = "";
        public string Key = "";
        /// <summary>"auto" (any USB serial scanner), "off", or a port like "COM4".</summary>
        public string Scanner = "auto";
        /// <summary>The vinyl on the Roland right now, as the app last heard (Vinyl swap prompt).</summary>
        public string Vinyl = "";
        /// <summary>Hold a sheet for another vinyl until "Loaded" is pressed (owner 2026-12-18, default on).</summary>
        public bool SwapPrompt = true;

        public static string PathName => Path.Combine(App.Dir, "station.json");

        public bool Ready => (Site.StartsWith("https://", StringComparison.OrdinalIgnoreCase) || Site.StartsWith("http://localhost", StringComparison.OrdinalIgnoreCase) || Site.StartsWith("http://127.0.0.1", StringComparison.Ordinal))
                             && Key.StartsWith("yps_", StringComparison.Ordinal);

        public static Config Load()
        {
            var c = new Config();
            try
            {
                if (File.Exists(PathName))
                {
                    var text = File.ReadAllText(PathName).TrimStart('﻿');
                    var d = Json.Parse(text);
                    c.Site = d.Str("site").Trim().TrimEnd('/');
                    c.Key = d.Str("key").Trim();
                    var s = d.Str("scanner").Trim();
                    if (s != "") c.Scanner = s;
                    c.Vinyl = d.Str("vinyl").Trim();
                    if (d.Get("swap_prompt") != null) c.SwapPrompt = d.Bool("swap_prompt");
                }
            }
            catch (Exception e)
            {
                Log.Error("Couldn't read station.json: " + e.Message);
            }
            return c;
        }

        public void Save()
        {
            var d = new Dictionary<string, object> { ["site"] = Site, ["key"] = Key, ["scanner"] = Scanner, ["vinyl"] = Vinyl, ["swap_prompt"] = SwapPrompt };
            File.WriteAllText(PathName, Json.Write(d));
        }
    }
}
