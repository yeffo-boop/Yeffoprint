using System.Collections.Generic;

namespace YeffoPrintStation
{
    /// <summary>
    /// Code 128 set B, the same encoder as label-print.js code128() on print
    /// run sheets. Packing slips carry "P&lt;order id&gt;" so scanning a slip
    /// opens its box (the Pack screen reads "P1188" as order 1188).
    /// </summary>
    internal static class Code128
    {
        private static readonly string[] Patterns = "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112".Split(' ');

        /// <summary>Bars as (x, width) in modules from the left, and the total width in modules (no quiet zones).</summary>
        public static (List<(int x, int w)> bars, int width) Encode(string text)
        {
            var codes = new List<int> { 104 };
            foreach (var ch in text)
            {
                int c = ch - 32;
                codes.Add(c >= 0 && c < 95 ? c : 0);
            }
            int sum = 104;
            for (int i = 1; i < codes.Count; i++) sum += codes[i] * i;
            codes.Add(sum % 103);
            codes.Add(106);
            var bars = new List<(int, int)>();
            int x = 0;
            foreach (var code in codes)
            {
                var widths = Patterns[code];
                for (int k = 0; k < widths.Length; k++)
                {
                    int w = widths[k] - '0';
                    if (k % 2 == 0) bars.Add((x, w));
                    x += w;
                }
            }
            return (bars, x);
        }
    }
}
