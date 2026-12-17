/*
 * Framebuffer: a 128x64 grid of RGB pixels plus a few drawing primitives.
 * Screen layouts only use these primitives (pixel, rectangle, text, bitmap),
 * so they map one to one onto displayio / framebuf calls on the hardware.
 *
 * brightness (0 to 1) scales every color as it is drawn. On the hardware this is the
 * same idea: multiply each color by the brightness before drawing, since that is what
 * sets how long each LED is on (and so how much current the panels draw).
 * The scaling is whole-number math in thousandths, halves up (2026-12-17): the board's
 * CircuitPython floats are coarser than the browser's, and 10 x 0.35 rounded to 3 here and
 * to 4 on the board. Colors are always whole numbers.
 *
 * LedRenderer: paints a Framebuffer onto a <canvas>, scaled up to look like LEDs.
 */
function Framebuffer(width, height, font) {
  this.width = width;
  this.height = height;
  this.font = font;
  this.brightness = 1;
  this.pixels = new Uint8ClampedArray(width * height * 3);
}

Framebuffer.prototype.clear = function () {
  this.pixels.fill(0);
};

Framebuffer.prototype.setPixel = function (x, y, c) {
  x = Math.floor(x); y = Math.floor(y);
  if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
  var i = (y * this.width + x) * 3;
  if (this.brightness !== this._b) { this._b = this.brightness; this._t = Math.round(this.brightness * 1000); }
  var t = this._t;
  this.pixels[i] = Math.floor((c[0] * t + 500) / 1000);
  this.pixels[i + 1] = Math.floor((c[1] * t + 500) / 1000);
  this.pixels[i + 2] = Math.floor((c[2] * t + 500) / 1000);
};

Framebuffer.prototype.fillRect = function (x, y, w, h, c) {
  for (var yy = y; yy < y + h; yy++) {
    for (var xx = x; xx < x + w; xx++) this.setPixel(xx, yy, c);
  }
};

Framebuffer.prototype.textWidth = function (text) {
  var n = String(text).length;
  return n ? n * this.font.advance - 1 : 0;
};

/* Cut text so it fits in maxWidth pixels. */
Framebuffer.prototype.fit = function (text, maxWidth) {
  text = String(text);
  var max = Math.floor((maxWidth + 1) / this.font.advance);
  return text.length <= max ? text : text.slice(0, max).replace(/\s+$/, "");
};

Framebuffer.prototype.drawText = function (text, x, y, c) {
  text = String(text).toUpperCase();
  var f = this.font;
  for (var n = 0; n < text.length; n++) {
    var rows = f.glyphs[text[n]] || f.glyphs["?"];
    for (var r = 0; r < f.height; r++) {
      for (var col = 0; col < f.width; col++) {
        if (rows[r][col] === "#") this.setPixel(x + n * f.advance + col, y + r, c);
      }
    }
  }
};

Framebuffer.prototype.drawTextRight = function (text, rightX, y, c) {
  this.drawText(text, rightX - this.textWidth(text) + 1, y, c);
};

Framebuffer.prototype.drawTextCenter = function (text, y, c) {
  this.drawText(text, Math.floor((this.width - this.textWidth(text)) / 2), y, c);
};

/* rows: array of strings; palette maps a character to a color. Unmapped characters are skipped. */
Framebuffer.prototype.drawBitmap = function (rows, x, y, palette) {
  for (var r = 0; r < rows.length; r++) {
    for (var col = 0; col < rows[r].length; col++) {
      var c = palette[rows[r][col]];
      if (c) this.setPixel(x + col, y + r, c);
    }
  }
};

function LedRenderer(canvas, fb) {
  this.canvas = canvas;
  this.fb = fb;
  this.pitch = 8;
  this.look = "led";
  canvas.width = fb.width * this.pitch;
  canvas.height = fb.height * this.pitch;
  this.ctx = canvas.getContext("2d");
  this.buildBase();
}

/* The unlit panel is drawn once and reused every frame (plus a plain black one, for screens that hide unlit LEDs). */
LedRenderer.prototype.buildBase = function () {
  var blank = document.createElement("canvas");
  blank.width = this.canvas.width;
  blank.height = this.canvas.height;
  var bctx = blank.getContext("2d");
  bctx.fillStyle = "#000";
  bctx.fillRect(0, 0, blank.width, blank.height);
  this.blank = blank;
  var base = document.createElement("canvas");
  base.width = this.canvas.width;
  base.height = this.canvas.height;
  var ctx = base.getContext("2d");
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, base.width, base.height);
  if (this.look === "led") {
    var p = this.pitch;
    ctx.fillStyle = "#161616";
    for (var y = 0; y < this.fb.height; y++) {
      for (var x = 0; x < this.fb.width; x++) {
        ctx.beginPath();
        ctx.arc(x * p + p / 2, y * p + p / 2, p * 0.38, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  this.base = base;
};

LedRenderer.prototype.setLook = function (look) {
  this.look = look;
  this.buildBase();
};

/* hideUnlit: unlit LEDs stay plain black instead of faint gray dots (the Game of Life, owner's choice). */
LedRenderer.prototype.draw = function (hideUnlit) {
  var ctx = this.ctx, p = this.pitch, px = this.fb.pixels, w = this.fb.width;
  ctx.drawImage(hideUnlit ? this.blank : this.base, 0, 0);
  for (var y = 0; y < this.fb.height; y++) {
    for (var x = 0; x < w; x++) {
      var i = (y * w + x) * 3;
      if (!px[i] && !px[i + 1] && !px[i + 2]) continue;
      ctx.fillStyle = "rgb(" + px[i] + "," + px[i + 1] + "," + px[i + 2] + ")";
      if (this.look === "led") {
        ctx.beginPath();
        ctx.arc(x * p + p / 2, y * p + p / 2, p * 0.42, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(x * p, y * p, p, p);
      }
    }
  }
};
