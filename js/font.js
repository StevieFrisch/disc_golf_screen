/*
 * Scoreboard bitmap font: 3 pixels wide, 5 pixels tall, 1 pixel gap (4 px advance).
 * 128 px / 4 = 32 characters per line.
 *
 * This object is the single source of truth for the font. The "Download font (BDF)"
 * button turns it into a .bdf file that CircuitPython's adafruit_bitmap_font can load
 * on the Matrix Portal S3, so the hardware draws exactly the same pixels.
 *
 * Each glyph is 5 rows of 3 characters: "#" is a lit pixel, "." is off.
 * Lowercase letters are drawn with the uppercase glyphs.
 */
var FONT_3X5 = {
  name: "scoreboard-3x5",
  width: 3,
  height: 5,
  advance: 4,
  glyphs: {
    " ": ["...", "...", "...", "...", "..."],
    "A": [".#.", "#.#", "###", "#.#", "#.#"],
    "B": ["##.", "#.#", "##.", "#.#", "##."],
    "C": [".##", "#..", "#..", "#..", ".##"],
    "D": ["##.", "#.#", "#.#", "#.#", "##."],
    "E": ["###", "#..", "##.", "#..", "###"],
    "F": ["###", "#..", "##.", "#..", "#.."],
    "G": [".##", "#..", "#.#", "#.#", ".##"],
    "H": ["#.#", "#.#", "###", "#.#", "#.#"],
    "I": ["###", ".#.", ".#.", ".#.", "###"],
    "J": ["..#", "..#", "..#", "#.#", ".#."],
    "K": ["#.#", "#.#", "##.", "#.#", "#.#"],
    "L": ["#..", "#..", "#..", "#..", "###"],
    "M": ["#.#", "###", "###", "#.#", "#.#"],
    "N": ["##.", "#.#", "#.#", "#.#", "#.#"],
    "O": [".#.", "#.#", "#.#", "#.#", ".#."],
    "P": ["##.", "#.#", "##.", "#..", "#.."],
    "Q": [".#.", "#.#", "#.#", "##.", ".##"],
    "R": ["##.", "#.#", "##.", "#.#", "#.#"],
    "S": [".##", "#..", ".#.", "..#", "##."],
    "T": ["###", ".#.", ".#.", ".#.", ".#."],
    "U": ["#.#", "#.#", "#.#", "#.#", "###"],
    "V": ["#.#", "#.#", "#.#", "#.#", ".#."],
    "W": ["#.#", "#.#", "###", "###", "#.#"],
    "X": ["#.#", "#.#", ".#.", "#.#", "#.#"],
    "Y": ["#.#", "#.#", ".#.", ".#.", ".#."],
    "Z": ["###", "..#", ".#.", "#..", "###"],
    "0": ["###", "#.#", "#.#", "#.#", "###"],
    "1": [".#.", "##.", ".#.", ".#.", "###"],
    "2": ["##.", "..#", ".#.", "#..", "###"],
    "3": ["##.", "..#", ".#.", "..#", "##."],
    "4": ["#.#", "#.#", "###", "..#", "..#"],
    "5": ["###", "#..", "##.", "..#", "##."],
    "6": [".##", "#..", "###", "#.#", "###"],
    "7": ["###", "..#", ".#.", ".#.", ".#."],
    "8": ["###", "#.#", "###", "#.#", "###"],
    "9": ["###", "#.#", "###", "..#", "##."],
    "-": ["...", "...", "###", "...", "..."],
    "+": ["...", ".#.", "###", ".#.", "..."],
    ".": ["...", "...", "...", "...", ".#."],
    ",": ["...", "...", "...", ".#.", "#.."],
    ":": ["...", ".#.", "...", ".#.", "..."],
    "/": ["..#", "..#", ".#.", "#..", "#.."],
    "'": [".#.", ".#.", "...", "...", "..."],
    "(": ["..#", ".#.", ".#.", ".#.", "..#"],
    ")": ["#..", ".#.", ".#.", ".#.", "#.."],
    "!": [".#.", ".#.", ".#.", "...", ".#."],
    "?": ["##.", "..#", ".#.", "...", ".#."],
    "&": [".#.", "#.#", ".#.", "#.#", ".##"],
    "#": ["#.#", "###", "#.#", "###", "#.#"],
    "%": ["#.#", "..#", ".#.", "#..", "#.#"],
    /* The degree sign, for the weather (2026-12-16). */
    "\u00b0": ["###", "#.#", "###", "...", "..."],
    /* For error messages on the update screen (2026-12-17): Python names and errors use them. */
    "_": ["...", "...", "...", "...", "###"],
    "[": ["##.", "#..", "#..", "#..", "##."],
    "]": [".##", "..#", "..#", "..#", ".##"],
    "=": ["...", "###", "...", "###", "..."],
    "\"": ["#.#", "#.#", "...", "...", "..."],
    /* The rest of the keyboard (owner, 2026-12-17: "$" showed as "?" in a song title). */
    "$": [".##", "##.", ".#.", ".##", "##."],
    "*": ["...", "#.#", ".#.", "#.#", "..."],
    ";": ["...", ".#.", "...", ".#.", "#.."],
    "<": ["..#", ".#.", "#..", ".#.", "..#"],
    ">": ["#..", ".#.", "..#", ".#.", "#.."],
    "@": [".##", "#.#", "###", "#..", ".##"],
    "\\": ["#..", "#..", ".#.", "..#", "..#"],
    "^": [".#.", "#.#", "...", "...", "..."],
    "`": ["#..", ".#.", "...", "...", "..."],
    "{": [".##", ".#.", "#..", ".#.", ".##"],
    "|": [".#.", ".#.", ".#.", ".#.", ".#."],
    "}": ["##.", ".#.", "..#", ".#.", "##."],
    "~": ["...", "##.", ".##", "...", "..."]
  }
};

/* Build a BDF font file (text) from a font object like FONT_3X5. */
function fontToBDF(font) {
  var cell = font.advance;
  var chars = [];
  Object.keys(font.glyphs).forEach(function (ch) {
    chars.push({ code: ch.charCodeAt(0), rows: font.glyphs[ch] });
    var lower = ch.toLowerCase();
    if (lower !== ch) chars.push({ code: lower.charCodeAt(0), rows: font.glyphs[ch] });
  });
  chars.sort(function (a, b) { return a.code - b.code; });

  var lines = [
    "STARTFONT 2.1",
    "FONT -misc-" + font.name + "-medium-r-normal--" + (font.height + 1) + "-" + (font.height + 1) * 10 + "-75-75-c-" + cell * 10 + "-iso10646-1",
    "SIZE " + (font.height + 1) + " 75 75",
    "FONTBOUNDINGBOX " + cell + " " + (font.height + 1) + " 0 -1",
    "STARTPROPERTIES 2",
    "FONT_ASCENT " + font.height,
    "FONT_DESCENT 1",
    "ENDPROPERTIES",
    "CHARS " + chars.length
  ];
  var swidth = Math.round(cell * 1000 / (font.height + 1));
  chars.forEach(function (c) {
    var hex = "U+" + ("0000" + c.code.toString(16).toUpperCase()).slice(-4);
    lines.push("STARTCHAR " + hex, "ENCODING " + c.code, "SWIDTH " + swidth + " 0",
      "DWIDTH " + cell + " 0", "BBX " + font.width + " " + font.height + " 0 0", "BITMAP");
    c.rows.forEach(function (row) {
      var bits = 0;
      for (var i = 0; i < 8; i++) bits = (bits << 1) | (row[i] === "#" ? 1 : 0);
      lines.push(("0" + bits.toString(16).toUpperCase()).slice(-2));
    });
    lines.push("ENDCHAR");
  });
  lines.push("ENDFONT");
  return lines.join("\n") + "\n";
}
