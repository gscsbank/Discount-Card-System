/**
 * Offline QR Code SVG Generator (ISO/IEC 18004, Byte Mode, Error Correction M)
 * Zero external dependencies — works completely offline for high-DPI A3 printing.
 */
(function (global) {
  'use strict';

  var PAD0 = 0xec;
  var PAD1 = 0x11;

  // GF(256) log/exp tables
  var EXP_TABLE = new Array(256);
  var LOG_TABLE = new Array(256);
  for (var i = 0; i < 8; i++) EXP_TABLE[i] = 1 << i;
  for (var i = 8; i < 256; i++) {
    EXP_TABLE[i] = EXP_TABLE[i - 4] ^ EXP_TABLE[i - 5] ^ EXP_TABLE[i - 6] ^ EXP_TABLE[i - 8];
  }
  for (var i = 0; i < 255; i++) LOG_TABLE[EXP_TABLE[i]] = i;

  function glog(n) {
    if (n < 1) throw new Error('glog(' + n + ')');
    return LOG_TABLE[n];
  }

  function gexp(n) {
    while (n < 0) n += 255;
    while (n >= 256) n -= 255;
    return EXP_TABLE[n];
  }

  function Poly(num, shift) {
    var offset = 0;
    while (offset < num.length && num[offset] === 0) offset++;
    this.num = new Array(num.length - offset + shift);
    for (var i = 0; i < num.length - offset; i++) this.num[i] = num[i + offset];
    for (var i = num.length - offset; i < this.num.length; i++) this.num[i] = 0;
  }

  Poly.prototype.get = function (index) {
    return this.num[index];
  };

  Poly.prototype.getLength = function () {
    return this.num.length;
  };

  Poly.prototype.multiply = function (e) {
    var num = new Array(this.getLength() + e.getLength() - 1).fill(0);
    for (var i = 0; i < this.getLength(); i++) {
      for (var j = 0; j < e.getLength(); j++) {
        num[i + j] ^= gexp(glog(this.get(i)) + glog(e.get(j)));
      }
    }
    return new Poly(num, 0);
  };

  Poly.prototype.mod = function (e) {
    if (this.getLength() - e.getLength() < 0) return this;
    var ratio = glog(this.get(0)) - glog(e.get(0));
    var num = this.num.slice();
    for (var i = 0; i < e.getLength(); i++) {
      num[i] ^= gexp(glog(e.get(i)) + ratio);
    }
    return new Poly(num, 0).mod(e);
  };

  function getErrorCorrectPolynomial(ecLength) {
    var a = new Poly([1], 0);
    for (var i = 0; i < ecLength; i++) {
      a = a.multiply(new Poly([1, gexp(i)], 0));
    }
    return a;
  }

  // RS block configs for Error Correction Level M (versions 1..10)
  var RS_BLOCKS_M = [
    null,
    [[1, 26, 16]],
    [[1, 44, 28]],
    [[1, 70, 44]],
    [[2, 50, 32]],
    [[2, 67, 43]],
    [[4, 43, 27]],
    [[4, 49, 31]],
    [[2, 60, 38], [2, 61, 39]],
    [[3, 58, 36], [2, 59, 37]],
    [[4, 69, 43], [1, 70, 44]]
  ];

  var PATTERN_POSITION_TABLE = [
    [],
    [6, 18],
    [6, 22],
    [6, 26],
    [6, 30],
    [6, 34],
    [6, 22, 38],
    [6, 24, 42],
    [6, 26, 46],
    [6, 28, 50]
  ];

  function getBCHDigit(data) {
    var digit = 0;
    while (data !== 0) {
      digit++;
      data >>>= 1;
    }
    return digit;
  }

  function getBCHTypeInfo(data) {
    var d = data << 10;
    while (getBCHDigit(d) - getBCHDigit(0x537) >= 0) {
      d ^= 0x537 << (getBCHDigit(d) - getBCHDigit(0x537));
    }
    return ((data << 10) | d) ^ 0x5412;
  }

  function getBCHTypeNumber(data) {
    var d = data << 12;
    while (getBCHDigit(d) - getBCHDigit(0x1f25) >= 0) {
      d ^= 0x1f25 << (getBCHDigit(d) - getBCHDigit(0x1f25));
    }
    return (data << 12) | d;
  }

  function BitBuffer() {
    this.buffer = [];
    this.length = 0;
  }

  BitBuffer.prototype.put = function (num, length) {
    for (var i = 0; i < length; i++) {
      this.putBit(((num >>> (length - i - 1)) & 1) === 1);
    }
  };

  BitBuffer.prototype.putBit = function (bit) {
    var bufIndex = Math.floor(this.length / 8);
    if (this.buffer.length <= bufIndex) this.buffer.push(0);
    if (bit) this.buffer[bufIndex] |= 0x80 >>> (this.length % 8);
    this.length++;
  };

  function getMask(maskPattern, i, j) {
    switch (maskPattern) {
      case 0: return (i + j) % 2 === 0;
      case 1: return i % 2 === 0;
      case 2: return j % 3 === 0;
      case 3: return (i + j) % 3 === 0;
      case 4: return (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0;
      case 5: return ((i * j) % 2) + ((i * j) % 3) === 0;
      case 6: return (((i * j) % 2) + ((i * j) % 3)) % 2 === 0;
      case 7: return (((i * j) % 3) + ((i + j) % 2)) % 2 === 0;
      default: return false;
    }
  }

  function getLostPoint(modules, moduleCount) {
    var lostPoint = 0;
    for (var row = 0; row < moduleCount; row++) {
      for (var col = 0; col < moduleCount; col++) {
        var sameCount = 0;
        var dark = modules[row][col];
        for (var r = -1; r <= 1; r++) {
          if (row + r < 0 || moduleCount <= row + r) continue;
          for (var c = -1; c <= 1; c++) {
            if (col + c < 0 || moduleCount <= col + c) continue;
            if (r === 0 && c === 0) continue;
            if (dark === modules[row + r][col + c]) sameCount++;
          }
        }
        if (sameCount > 5) lostPoint += 3 + sameCount - 5;
      }
    }
    for (var row = 0; row < moduleCount - 1; row++) {
      for (var col = 0; col < moduleCount - 1; col++) {
        var count = 0;
        if (modules[row][col]) count++;
        if (modules[row + 1][col]) count++;
        if (modules[row][col + 1]) count++;
        if (modules[row + 1][col + 1]) count++;
        if (count === 0 || count === 4) lostPoint += 3;
      }
    }
    for (var row = 0; row < moduleCount; row++) {
      for (var col = 0; col < moduleCount - 6; col++) {
        if (
          modules[row][col] && !modules[row][col + 1] && modules[row][col + 2] &&
          modules[row][col + 3] && modules[row][col + 4] && !modules[row][col + 5] && modules[row][col + 6]
        ) lostPoint += 40;
      }
    }
    for (var col = 0; col < moduleCount; col++) {
      for (var row = 0; row < moduleCount - 6; row++) {
        if (
          modules[row][col] && !modules[row + 1][col] && modules[row + 2][col] &&
          modules[row + 3][col] && modules[row + 4][col] && !modules[row + 5][col] && modules[row + 6][col]
        ) lostPoint += 40;
      }
    }
    var darkCount = 0;
    for (var col = 0; col < moduleCount; col++) {
      for (var row = 0; row < moduleCount; row++) {
        if (modules[row][col]) darkCount++;
      }
    }
    var ratio = Math.abs((100 * darkCount) / moduleCount / moduleCount - 50) / 5;
    lostPoint += ratio * 10;
    return lostPoint;
  }

  function encodeQR(text) {
    var bytes = new TextEncoder().encode(text);
    var typeNumber = 1;
    var rsBlocks;
    while (typeNumber <= 10) {
      var spec = RS_BLOCKS_M[typeNumber];
      var totalDataBytes = 0;
      for (var i = 0; i < spec.length; i++) totalDataBytes += spec[i][0] * spec[i][2];
      var headerBits = 4 + (typeNumber < 10 ? 8 : 16);
      if (bytes.length * 8 + headerBits <= totalDataBytes * 8) {
        rsBlocks = [];
        for (var i = 0; i < spec.length; i++) {
          for (var j = 0; j < spec[i][0]; j++) {
            rsBlocks.push({ totalCount: spec[i][1], dataCount: spec[i][2] });
          }
        }
        break;
      }
      typeNumber++;
    }
    if (!rsBlocks) throw new Error('Text too long for QR');

    var buffer = new BitBuffer();
    buffer.put(4, 4); // Byte mode
    buffer.put(bytes.length, typeNumber < 10 ? 8 : 16);
    for (var i = 0; i < bytes.length; i++) buffer.put(bytes[i], 8);

    var totalDataCount = 0;
    for (var i = 0; i < rsBlocks.length; i++) totalDataCount += rsBlocks[i].dataCount;

    if (buffer.length + 4 <= totalDataCount * 8) buffer.put(0, 4);
    while (buffer.length % 8 !== 0) buffer.putBit(false);
    while (true) {
      if (buffer.length >= totalDataCount * 8) break;
      buffer.put(PAD0, 8);
      if (buffer.length >= totalDataCount * 8) break;
      buffer.put(PAD1, 8);
    }

    var offset = 0;
    var maxDcCount = 0;
    var maxEcCount = 0;
    var dcdata = new Array(rsBlocks.length);
    var ecdata = new Array(rsBlocks.length);

    for (var r = 0; r < rsBlocks.length; r++) {
      var dcCount = rsBlocks[r].dataCount;
      var ecCount = rsBlocks[r].totalCount - dcCount;
      maxDcCount = Math.max(maxDcCount, dcCount);
      maxEcCount = Math.max(maxEcCount, ecCount);
      dcdata[r] = new Array(dcCount);
      for (var i = 0; i < dcCount; i++) dcdata[r][i] = 0xff & buffer.buffer[i + offset];
      offset += dcCount;

      var rsPoly = getErrorCorrectPolynomial(ecCount);
      var rawPoly = new Poly(dcdata[r], rsPoly.getLength() - 1);
      var modPoly = rawPoly.mod(rsPoly);
      ecdata[r] = new Array(rsPoly.getLength() - 1);
      for (var i = 0; i < ecdata[r].length; i++) {
        var modIndex = i + modPoly.getLength() - ecdata[r].length;
        ecdata[r][i] = modIndex >= 0 ? modPoly.get(modIndex) : 0;
      }
    }

    var data = [];
    for (var i = 0; i < maxDcCount; i++) {
      for (var r = 0; r < rsBlocks.length; r++) {
        if (i < dcdata[r].length) data.push(dcdata[r][i]);
      }
    }
    for (var i = 0; i < maxEcCount; i++) {
      for (var r = 0; r < rsBlocks.length; r++) {
        if (i < ecdata[r].length) data.push(ecdata[r][i]);
      }
    }

    var moduleCount = typeNumber * 4 + 17;
    var bestModules = null;
    var minLostPoint = Infinity;

    for (var maskPattern = 0; maskPattern < 8; maskPattern++) {
      var modules = Array.from({ length: moduleCount }, function () {
        return new Array(moduleCount).fill(null);
      });

      function setupPositionProbePattern(row, col) {
        for (var r = -1; r <= 7; r++) {
          if (row + r <= -1 || moduleCount <= row + r) continue;
          for (var c = -1; c <= 7; c++) {
            if (col + c <= -1 || moduleCount <= col + c) continue;
            modules[row + r][col + c] =
              (0 <= r && r <= 6 && (c === 0 || c === 6)) ||
              (0 <= c && c <= 6 && (r === 0 || r === 6)) ||
              (2 <= r && r <= 4 && 2 <= c && c <= 4);
          }
        }
      }

      setupPositionProbePattern(0, 0);
      setupPositionProbePattern(moduleCount - 7, 0);
      setupPositionProbePattern(0, moduleCount - 7);

      var pos = PATTERN_POSITION_TABLE[typeNumber - 1];
      for (var i = 0; i < pos.length; i++) {
        for (var j = 0; j < pos.length; j++) {
          var row = pos[i];
          var col = pos[j];
          if (modules[row][col] !== null) continue;
          for (var r = -2; r <= 2; r++) {
            for (var c = -2; c <= 2; c++) {
              modules[row + r][col + c] =
                r === -2 || r === 2 || c === -2 || c === 2 || (r === 0 && c === 0);
            }
          }
        }
      }

      for (var r = 8; r < moduleCount - 8; r++) {
        if (modules[r][6] === null) modules[r][6] = r % 2 === 0;
      }
      for (var c = 8; c < moduleCount - 8; c++) {
        if (modules[6][c] === null) modules[6][c] = c % 2 === 0;
      }

      // Reserve format info (EC Level M = 0)
      var bits = getBCHTypeInfo((0 << 3) | maskPattern);
      for (var i = 0; i < 15; i++) {
        var mod = ((bits >> i) & 1) === 1;
        if (i < 6) modules[i][8] = mod;
        else if (i < 8) modules[i + 1][8] = mod;
        else modules[moduleCount - 15 + i][8] = mod;

        if (i < 8) modules[8][moduleCount - i - 1] = mod;
        else if (i < 9) modules[8][15 - i - 1 + 1] = mod;
        else modules[8][15 - i - 1] = mod;
      }
      modules[moduleCount - 8][8] = true;

      if (typeNumber >= 7) {
        var tbits = getBCHTypeNumber(typeNumber);
        for (var i = 0; i < 18; i++) {
          var mod = ((tbits >> i) & 1) === 1;
          modules[Math.floor(i / 3)][(i % 3) + moduleCount - 8 - 3] = mod;
          modules[(i % 3) + moduleCount - 8 - 3][Math.floor(i / 3)] = mod;
        }
      }

      // Map data
      var inc = -1;
      var row = moduleCount - 1;
      var bitIndex = 7;
      var byteIndex = 0;

      for (var col = moduleCount - 1; col > 0; col -= 2) {
        if (col === 6) col--;
        while (true) {
          for (var c = 0; c < 2; c++) {
            if (modules[row][col - c] === null) {
              var dark = false;
              if (byteIndex < data.length) {
                dark = ((data[byteIndex] >>> bitIndex) & 1) === 1;
              }
              if (getMask(maskPattern, row, col - c)) dark = !dark;
              modules[row][col - c] = dark;
              bitIndex--;
              if (bitIndex === -1) {
                byteIndex++;
                bitIndex = 7;
              }
            }
          }
          row += inc;
          if (row < 0 || moduleCount <= row) {
            row -= inc;
            inc = -inc;
            break;
          }
        }
      }

      var lost = getLostPoint(modules, moduleCount);
      if (lost < minLostPoint) {
        minLostPoint = lost;
        bestModules = modules;
      }
    }

    return { modules: bestModules, count: moduleCount };
  }

  function createQRSvg(text, sizePx) {
    var qr = encodeQR(String(text));
    var count = qr.count;
    var margin = 2;
    var total = count + margin * 2;
    var pathParts = [];
    for (var r = 0; r < count; r++) {
      for (var c = 0; c < count; c++) {
        if (qr.modules[r][c]) {
          pathParts.push('M' + (c + margin) + ',' + (r + margin) + 'h1v1h-1z');
        }
      }
    }
    var dim = sizePx || 120;
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
      total +
      ' ' +
      total +
      '" width="' +
      dim +
      '" height="' +
      dim +
      '" shape-rendering="crispEdges">' +
      '<rect width="100%" height="100%" fill="#ffffff"/>' +
      '<path d="' +
      pathParts.join('') +
      '" fill="#000000"/>' +
      '</svg>'
    );
  }

  global.OfflineQR = {
    toSvg: createQRSvg
  };
})(window);
