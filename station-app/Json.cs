using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Web.Script.Serialization;

namespace YeffoPrintStation
{
    /// <summary>Small helpers over JavaScriptSerializer's dictionaries (no extra DLLs).</summary>
    internal static class Json
    {
        private static readonly JavaScriptSerializer Serializer = new JavaScriptSerializer { MaxJsonLength = int.MaxValue, RecursionLimit = 64 };

        public static Dictionary<string, object> Parse(string text)
        {
            if (string.IsNullOrWhiteSpace(text)) return new Dictionary<string, object>();
            return Serializer.DeserializeObject(text) as Dictionary<string, object> ?? new Dictionary<string, object>();
        }

        public static string Write(object value) => Serializer.Serialize(value);

        public static object Get(this IDictionary<string, object> d, string key)
            => d != null && d.TryGetValue(key, out var v) ? v : null;

        public static string Str(this IDictionary<string, object> d, string key)
        {
            var v = d.Get(key);
            if (v == null) return "";
            if (v is bool b) return b ? "1" : "";
            return Convert.ToString(v, CultureInfo.InvariantCulture) ?? "";
        }

        public static bool Bool(this IDictionary<string, object> d, string key)
        {
            var v = d.Get(key);
            if (v is bool b) return b;
            if (v == null) return false;
            var s = Convert.ToString(v, CultureInfo.InvariantCulture);
            return s != "" && s != "0" && !s.Equals("false", StringComparison.OrdinalIgnoreCase);
        }

        public static double Num(this IDictionary<string, object> d, string key)
        {
            var v = d.Get(key);
            if (v == null) return 0;
            try { return Convert.ToDouble(v, CultureInfo.InvariantCulture); } catch { return 0; }
        }

        public static int Int(this IDictionary<string, object> d, string key) => (int)Math.Round(d.Num(key));

        public static Dictionary<string, object> Obj(this IDictionary<string, object> d, string key)
            => d.Get(key) as Dictionary<string, object> ?? new Dictionary<string, object>();

        public static List<Dictionary<string, object>> List(this IDictionary<string, object> d, string key)
        {
            var list = new List<Dictionary<string, object>>();
            if (d.Get(key) is IEnumerable items && !(d.Get(key) is string))
                foreach (var item in items)
                    if (item is Dictionary<string, object> o) list.Add(o);
            return list;
        }

        public static List<string> Strings(this IDictionary<string, object> d, string key)
        {
            var list = new List<string>();
            if (d.Get(key) is IEnumerable items && !(d.Get(key) is string))
                foreach (var item in items)
                    if (item != null) list.Add(Convert.ToString(item, CultureInfo.InvariantCulture));
            return list;
        }
    }
}
