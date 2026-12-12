/**
 * FLOURICH DASHBOARD - Backend
 * Auto-initialization untuk sheet yang belum ada
 */

// ============================================================
// KONFIGURASI ENVIRONMENT (DEV / PROD)
// ============================================================
// Ubah nilai ACTIVE_ENV ke 'PROD' jika ingin menggunakan database asli/live, 
// atau 'DEV' untuk database testing/development.
var ACTIVE_ENV = 'PROD'; 

// Ganti dengan ID Spreadsheet untuk masing-masing environment
var SHEET_ID_PROD = '17nWhZx32MhOWI6OnADqisHwjsmAYrBug4-rRT_CjUJQ'; // Database Asli
var SHEET_ID_DEV = '1CVrF7B3TfTF8LYM5neg14gHfhgRS5O7hELlEMwCAWzk';       // Database Testing

// Dipakai sebagai fallback terakhir HPP baris lama tanpa Modal saat master
// produk tidak ditemukan; tidak pernah dipakai mengestimasi pengeluaran.
var BIAYA_OPERASIONAL_CATATAN = 'Laba bersih = laba kotor - pengeluaran tercatat (sheet Credit/Debit).';

// ============================================================
// HPP - REFERENSI (fallback terakhir bila master produk belum punya HPP)
// ============================================================
// Sumber utama HPP laporan adalah kolom HPP di sheet Produk (master).
// Tabel ini hanya fallback bila produk tidak ditemukan / HPP-nya kosong.
// Angka = katalog 2026 (source of truth):
//   Semangka Leci 250/350/500 : 7.500 / 9.000 / 11.000
//   WNA        250/350/500    : 9.500 / 10.500 / 17.500
//   Semangka Susu 350         : 10.000
var HPP_RATES = {
  DEFAULT: { 250: 7500, 350: 9000, 500: 11000 },
  WNA: { 250: 9500, 350: 10500, 500: 17500 },
  // Semangka Susu WAJIB punya kelompok sendiri. Tanpa ini "Semangsu 350 ml"
  // jatuh ke DEFAULT (9.000) - salah 1.000 per unit dari katalog 10.000.
  SUSU: { 350: 10000 }
};

// Nama lama produk yang sudah diganti nama barunya (keputusan pemilik usaha):
// "Menu Opsional" & "Semangka Potong" pada baris penjualan lama = produk yang
// sekarang bernama Semangka Susu 350 ml, jadi HPP-nya ikut katalog Susu
// (10.000), bukan HPP default Semangka Leci (7.500).
// Key = nama lowercase persis, value = kunci kanonik jenis|volume.
var ALIAS_PRODUK = {
  'menu opsional': 'susu|350',
  'semangka potong': 'susu|350'
};

function getHppRate(namaProduk, volume) {
  var kunci = _kunciProduk(namaProduk); // sudah termasuk ALIAS_PRODUK
  var jenis, volNum;
  if (kunci) {
    jenis = kunci.split('|')[0];
    volNum = Number(kunci.split('|')[1]);
  } else {
    // Nama tanpa istilah/volume dikenal: pertahankan deteksi lama.
    var nama = String(namaProduk || '').toUpperCase();
    // Wonapel = Wortel Nanas Apel (varian WNA yang tidak mengandung substring
    // 'WNA' maupun 'WORTEL NANAS APEL' di namanya).
    jenis = (nama.indexOf('WNA') !== -1 || nama.indexOf('WORTEL NANAS APEL') !== -1 || nama.indexOf('WONAPEL') !== -1) ? 'wna'
      : ((nama.indexOf('SEMANGKA SUSU') !== -1 || nama.indexOf('SEMANGSU') !== -1) ? 'susu' : 'default');
    volNum = Number(volume || 250);
  }
  var rates = jenis === 'wna' ? HPP_RATES.WNA : (jenis === 'susu' ? HPP_RATES.SUSU : HPP_RATES.DEFAULT);
  var fallback = jenis === 'wna' ? 9500 : (jenis === 'susu' ? 10000 : 7500);
  return rates[volNum] || fallback;
}

// Kunci kanonik "jenis|volume" untuk mencocokkan nama produk yang berbeda
// istilah. Sheet Produksi memakai nama POS (Semangci / Wonapel / Semangsu),
// sedangkan katalog & nama transaksi lama memakai (Semangka Leci / WNA /
// Semangka Susu), ditambah nama lama di ALIAS_PRODUK. Match by nama persis
// membuat HPP master TIDAK PERNAH terbaca untuk varian yang namanya beda,
// sehingga laporan diam-diam jatuh ke tabel fallback dan tidak ikut saat
// master diupdate.
// Return '' bila jenis/volume tidak terbaca (pemanggil pakai nama persis).
function _kunciProduk(namaProduk) {
  var n = String(namaProduk || '').trim().toLowerCase();
  if (!n) return '';
  var alias = ALIAS_PRODUK[n];
  if (alias) return alias; // nama lama: langsung ke produk penggantinya
  var m = n.match(/\b(250|350|500)\b/);
  if (!m) return ''; // tanpa volume tidak boleh dicocokkan (risiko varian ketuker)
  var jenis = '';
  if (n.indexOf('semangka leci') !== -1 || n.indexOf('semangci') !== -1 || n.indexOf('semgaci') !== -1) jenis = 'leci';
  else if (n.indexOf('wna') !== -1 || n.indexOf('wonapel') !== -1 || n.indexOf('wortel nanas apel') !== -1) jenis = 'wna';
  else if (n.indexOf('semangka susu') !== -1 || n.indexOf('semangsu') !== -1) jenis = 'susu';
  if (!jenis) return '';
  return jenis + '|' + m[1];
}

// Cari HPP di peta master {namaLower atau kunciKanonik: hpp}.
function _hppDariMap(map, namaProduk) {
  if (!map) return 0;
  var k = String(namaProduk || '').trim().toLowerCase();
  if (map[k]) return map[k];
  var kc = _kunciProduk(namaProduk);
  return kc && map[kc] ? map[kc] : 0;
}

// Extract volume (250/350/500) dari nama produk, mis. "Semangka Leci 350 ml"
// -> 350. Return 0 bila tidak ada volume di nama.
function _extractVolumeFromName(namaProduk) {
  var m = String(namaProduk || '').match(/\b(250|350|500)\b/);
  return m ? Number(m[1]) : 0;
}

// ============================================================
// MASTER PRODUK - BACA KOLOM HPP (schema v2)
// ============================================================
// Pastikan sheet Produk punya kolom HPP (schema: ID | Nama | Stok | Harga | HPP).
// Aman dipanggil berulang: sheet lama tanpa HPP ditambah kolomnya sekali,
// header ditulis, isi baris lama TIDAK diubah (tetap kosong = fallback tabel).
function _ensureProdukHppColumn(ss) {
  var sheet = ss.getSheetByName('Produk');
  if (!sheet) return null;
  var lastCol = sheet.getLastColumn();
  if (lastCol >= 5 && String(sheet.getRange(1, 5).getValue()).trim().toUpperCase() === 'HPP') return sheet;
  // Cari header HPP di kolom manapun (mis. sheet sudah diatur manual)
  if (lastCol >= 1) {
    var head = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    for (var i = 0; i < head.length; i++) {      if (String(head[i] || '').trim().toUpperCase() === 'HPP') return sheet;
    }
  }
  var col = sheet.getLastColumn() + 1;
  sheet.getRange(1, col).setValue('HPP');
  sheet.getRange(1, col).setFontWeight('bold');
  return sheet;
}

function _ensureProdukDiscountColumns(sheet) {
  if (!sheet) return null;
  var headers = sheet.getLastColumn() >= 1
    ? sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0]
    : [];
  var required = ['Diskon Aktif', 'Tipe Diskon', 'Nilai Diskon'];
  for (var i = 0; i < required.length; i++) {
    var normalized = required[i].toLowerCase();
    var found = headers.some(function (header) {
      return String(header || '').trim().toLowerCase() === normalized;
    });
    if (!found) {
      var col = sheet.getLastColumn() + 1;
      sheet.getRange(1, col).setValue(required[i]);
      sheet.getRange(1, col).setFontWeight('bold');
      headers[col - 1] = required[i];
    }
  }
  return sheet;
}

function _idxProdukHeader(header, aliases, fallback) {
  var normalized = header.map(function (value) {
    return String(value || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
  });
  for (var i = 0; i < aliases.length; i++) {
    var idx = normalized.indexOf(String(aliases[i]).toLowerCase().replace(/[\s_-]+/g, ''));
    if (idx !== -1) return idx;
  }
  return fallback;
}

function _diskonAktif(value) {
  return value === true || ['true', '1', 'ya', 'yes'].indexOf(String(value || '').trim().toLowerCase()) !== -1;
}

function _validasiDiskonProduk(aktif, tipe, nilai, harga) {
  if (!aktif) return '';
  if (!isFinite(harga) || harga < 0) return 'Harga produk tidak valid';
  if (tipe !== 'PERSEN' && tipe !== 'NOMINAL') return 'Tipe diskon harus Persen atau Nominal';
  if (!isFinite(nilai) || nilai <= 0) return 'Nilai diskon harus lebih dari 0';
  if (tipe === 'PERSEN' && nilai > 100) return 'Diskon persen maksimal 100%';
  if (tipe === 'NOMINAL' && nilai > harga) return 'Diskon nominal tidak boleh melebihi harga produk';
  return '';
}

// Ambil HPP/unit dari master Produk. Return {rate, found} — found=false
// berarti produk tidak ada di master / HPP kosong (pemanggil memakai fallback).
function _getMasterHpp(ss, namaProduk) {
  var sheet = ss.getSheetByName('Produk');
  if (!sheet) return { rate: 0, found: false };
  var values = sheet.getDataRange().getValues();
  if (!values || values.length <= 1) return { rate: 0, found: false };
  var header = values[0].map(function (h) { return String(h || '').trim().toLowerCase(); });
  var idxNama = header.indexOf('nama produk');
  if (idxNama === -1) idxNama = header.indexOf('nama');
  var idxHpp = header.indexOf('hpp');
  if (idxNama === -1 || idxHpp === -1) return { rate: 0, found: false };
  var target = String(namaProduk || '').trim().toLowerCase();
  var targetKey = _kunciProduk(namaProduk);
  for (var i = 1; i < values.length; i++) {
    var nmBaris = String(values[i][idxNama] || '').trim().toLowerCase();
    // Cocok persis ATAU lewat kunci kanonik jenis|volume, supaya nama POS
    // (Semangci/Wonapel/Semangsu) tetap terbaca oleh nama katalog (Semangka
    // Leci/WNA/Semangka Susu) dan sebaliknya.
    if (nmBaris === target || (targetKey && nmBaris && _kunciProduk(nmBaris) === targetKey)) {
      var hpp = _num(values[i][idxHpp]);
      return hpp > 0 ? { rate: hpp, found: true } : { rate: 0, found: false };
    }
}
  return { rate: 0, found: false };
}

// HPP efektif per transaksi: master produk dulu, fallback tabel referensi
// (nama+volume) terakhir. Volume diambil dari nama produk bila kolom Volume
// tidak tersedia, lalu default 250.
function _resolveHpp(ss, namaProduk, volume) {
  var master = _getMasterHpp(ss, namaProduk);
  if (master.found) return master.rate;
  var vol = Number(volume || 0) || _extractVolumeFromName(namaProduk) || 250;
  return getHppRate(namaProduk, vol);
}

// Peta HPP master {namaLower: hpp} — dibaca SEKALI per eksekusi laporan
// (jangan panggil _getMasterHpp per baris: tiap panggilan membaca ulang sheet).
function _readMasterHppMap(ss) {
  var map = {};
  try {
    var sheet = ss.getSheetByName('Produk');
    if (!sheet) return map;
    var values = sheet.getDataRange().getValues();
    if (!values || values.length <= 1) return map;
    var header = values[0].map(function (h) { return String(h || '').trim().toLowerCase(); });
    var idxNama = header.indexOf('nama produk') !== -1 ? header.indexOf('nama produk') : (header.indexOf('nama') !== -1 ? header.indexOf('nama') : 1);
    var idxHpp = header.indexOf('hpp');
    if (idxNama === -1 || idxHpp === -1) return map;
    for (var i = 1; i < values.length; i++) {
      var nm = String(values[i][idxNama] || '').trim();
      var hpp = _num(values[i][idxHpp]);
      if (nm && hpp > 0) {
        map[nm.toLowerCase()] = hpp;
        var kc = _kunciProduk(nm); // kunci kanonik: nama POS <-> nama katalog
        if (kc) map[kc] = hpp;
      }
    }
  } catch (e) { Logger.log('ERROR _readMasterHppMap: ' + e); }
  return map;
}

// ============================================================
// NILAI STOK (inventory: kondisi saat ini, bebas filter tanggal)
// Nilai Stok = Qty x HPP/unit. Satu implementasi untuk semua pemanggil:
// getNilaiStok (kotak Nilai Stok) dan getProdukList (daftar produk) memakai
// helper ini agar angkanya tidak mungkin berbeda. HPP: master dulu, lalu
// tabel referensi PRODUK_REFERENSI, lalu katalog getHppRate.
function _hitungNilaiStok(values, idxNama, idxStok, idxHpp) {
  var total = 0, unit = 0, rincian = [];
  for (var i = 1; i < values.length; i++) {
    var nm = String(values[i][idxNama] || '').trim();
    if (!nm) continue;
    var stok = _num(values[i][idxStok]);
    var hppRef = null;
    for (var r = 0; r < PRODUK_REFERENSI.length; r++) {
      if (PRODUK_REFERENSI[r].nama.toLowerCase() === nm.toLowerCase()) { hppRef = PRODUK_REFERENSI[r]; break; }
    }
    var hpp = (idxHpp !== -1 && _num(values[i][idxHpp]) > 0) ? _num(values[i][idxHpp])
      : (hppRef ? hppRef.hpp : getHppRate(nm, _extractVolumeFromName(nm) || 250));
    total += hpp * stok;
    unit += stok;
    rincian.push({ nama: nm, stok: stok, hpp: hpp, nilai: hpp * stok });
  }
  return { nilaiStok: total, totalUnit: unit, rincian: rincian };
}

// ============================================================
function getNilaiStok(token, cabangFilter) {
  return _guardToken(function () {
    var sess = _verifyToken(token, false);
    var filterCabang = _cabangEfektif(sess, cabangFilter);
    var ss = getSpreadsheet();
    var sheet = ss.getSheetByName('Produk');
    if (!sheet) return { status: 'success', nilaiStok: 0, totalUnit: 0, rincian: [] };
    _ensureProdukHppColumn(ss);
    var values = sheet.getDataRange().getValues();
    if (!values || values.length <= 1) return { status: 'success', nilaiStok: 0, totalUnit: 0, rincian: [] };
    var header = values[0].map(function (h) { return String(h || '').trim().toLowerCase(); });
    // Stok per cabang: hanya bila sheet Produk memang punya kolom Cabang.
    var idxCabangProduk = _idxKolomCabang(values[0]);
    if (filterCabang && idxCabangProduk !== -1) {
      var cabangLowerNs = filterCabang.toLowerCase();
      var tersaring = [values[0]];
      for (var vi = 1; vi < values.length; vi++) {
        if (String(values[vi][idxCabangProduk] || '').trim().toLowerCase() === cabangLowerNs) tersaring.push(values[vi]);
      }
      values = tersaring;
    }
    var idxNama = header.indexOf('nama produk') !== -1 ? header.indexOf('nama produk') : (header.indexOf('nama') !== -1 ? header.indexOf('nama') : 1);
    var idxStok = header.indexOf('stok') !== -1 ? header.indexOf('stok') : 2;
    var idxHpp = header.indexOf('hpp');
    var hasil = _hitungNilaiStok(values, idxNama, idxStok, idxHpp);
    return { status: 'success', nilaiStok: hasil.nilaiStok, totalUnit: hasil.totalUnit, rincian: hasil.rincian };
  });
}

// ============================================================
// BACKFILL MANUAL (opsional, TIDAK dijalankan otomatis)
// Tulis ulang kolom Modal baris Penjualan sesuai HPP master saat ini,
// bila ingin laporan historis mengikuti HPP baru. Panggil dari editor
// Apps Script; histori asli TIDAK diubah kecuali fungsi ini dijalankan.
// ============================================================
function backfillHppPenjualan() {
  var ss = getSpreadsheet();
  var pj = _ensurePenjualanHppColumns(ss);
  if (!pj.sheet) return { status: 'error', message: 'Sheet Penjualan tidak ditemukan' };
  var masterHppMap = _readMasterHppMap(ss);
  var values = pj.sheet.getDataRange().getValues();
  var header = values[0].map(function (h) { return String(h || '').trim().toLowerCase(); });
  var idxJumlah = header.indexOf('jumlah');
  var idxModal = header.indexOf('modal');
  var idxNama = header.indexOf('nama produk');
  if (idxJumlah === -1 || idxModal === -1 || idxNama === -1) {
    return { status: 'error', message: 'Kolom Jumlah/Modal/Nama Produk tidak terdeteksi' };
  }
  var changed = 0;
  for (var i = 1; i < values.length; i++) {
    var nm = String(values[i][idxNama] || '').trim();
    var jml = Number(values[i][idxJumlah] || 0);
    if (!nm || jml <= 0) continue;
    var hppSat = _hppDariMap(masterHppMap, nm) || getHppRate(nm, _extractVolumeFromName(nm) || 250);
    var modalBaru = hppSat * jml;
    if (Number(values[i][idxModal] || 0) !== modalBaru) {
      pj.sheet.getRange(i + 1, idxModal + 1).setValue(modalBaru);
      changed++;
    }
  }
  return { status: 'success', message: 'Kolom Modal diperbarui pada ' + changed + ' baris.' };
}

// Daftar produk referensi awal (HPP & harga jual katalog 2026).
// Dipakai _seedHppDefaults: mengisi kolom HPP master yang masih KOSONG dan
// menambah produk yang belum ada — TIDAK pernah menimpa nilai yang sudah diisi.
var PRODUK_REFERENSI = [
  { id: 'PRD001', nama: 'Semangka Leci 250 ml', stok: 0, harga: 10000, hpp: 7500 },
  { id: 'PRD002', nama: 'Semangka Leci 350 ml', stok: 0, harga: 14000, hpp: 9000 },
  { id: 'PRD003', nama: 'Semangka Leci 500 ml', stok: 0, harga: 20000, hpp: 11000 },
  { id: 'PRD004', nama: 'WNA 250 ml', stok: 0, harga: 12000, hpp: 9500 },
  { id: 'PRD005', nama: 'WNA 350 ml', stok: 0, harga: 15000, hpp: 10500 },
  { id: 'PRD006', nama: 'WNA 500 ml', stok: 0, harga: 23000, hpp: 17500 },
  { id: 'PRD007', nama: 'Semangka Susu 350 ml', stok: 0, harga: 15000, hpp: 10000 }
];

// Isi HPP master yang masih kosong + tambahkan produk referensi yang belum ada.
// Hanya SUPER_ADMIN. Aman dijalankan berulang (idempotent).
// Pencocokan memakai kunci kanonik jenis|volume: sheet Produksi memakai nama
// POS (Semangci/Wonapel/Semangsu) sementara referensi memakai nama katalog
// (Semangka Leci/WNA/Semangka Susu). Tanpa ini fungsi ini mengira "produk
// belum ada" lalu MENAMBAH 7 baris duplikat sehingga master tercampur dua
// istilah dan stok/penjualan terbelah dua.
function isiHppMasterProduk(token) {
  return _guardToken(function () {
    _verifyToken(token, true);
    var ss = getSpreadsheet();
    var sheet = _ensureProdukHppColumn(ss);
    if (!sheet) return { status: 'error', message: 'Sheet Produk tidak ditemukan' };
    var values = sheet.getDataRange().getValues();
    var header = values[0].map(function (h) { return String(h || '').trim().toLowerCase(); });
    var idxId = header.indexOf('id produk') !== -1 ? header.indexOf('id produk') : 0;
    var idxNama = header.indexOf('nama produk') !== -1 ? header.indexOf('nama produk') : (header.indexOf('nama') !== -1 ? header.indexOf('nama') : 1);
    var idxStok = header.indexOf('stok') !== -1 ? header.indexOf('stok') : 2;
    var idxHarga = header.indexOf('harga') !== -1 ? header.indexOf('harga') : 3;
    var idxHpp = header.indexOf('hpp');
    if (idxHpp === -1) return { status: 'error', message: 'Kolom HPP gagal disiapkan' };

    var byName = {}, byKey = {};
    for (var i = 1; i < values.length; i++) {
      var nm = String(values[i][idxNama] || '').trim();
      if (nm) {
        byName[nm.toLowerCase()] = i + 1; // row number sheet
        var kc = _kunciProduk(nm);
        if (kc && !byKey[kc]) byKey[kc] = i + 1;
      }
    }
    var diisi = 0, ditambah = 0;
    for (var r = 0; r < PRODUK_REFERENSI.length; r++) {
      var ref = PRODUK_REFERENSI[r];
      var rowNum = byName[ref.nama.toLowerCase()] || byKey[_kunciProduk(ref.nama)] || 0;
      if (rowNum) {
        if (Number(values[rowNum - 1][idxHpp] || 0) <= 0) {
          sheet.getRange(rowNum, idxHpp + 1).setValue(ref.hpp);
          diisi++;
        }
      } else {
        sheet.appendRow([ref.id, ref.nama, ref.stok, ref.harga, ref.hpp]);
        ditambah++;
      }
    }
    _invalidateProdukCache();
    return {
      status: 'success',
      message: 'HPP master diisi untuk ' + diisi + ' produk' + (ditambah ? ', ' + ditambah + ' produk referensi ditambahkan' : '') + '.'
    };
  });
}

// ============================================================
// PERBAIKAN DATA: ISI TANGGAL KOSONG DARI ID TRANSAKSI
// ============================================================
// 45 baris penjualan lama punya kolom Tanggal KOSONG, akibatnya
// _parseSheetDateKey() return '' dan barisnya DILEWATI SENYAP dari semua
// KPI (total Rp 681.000 / 52 unit tidak pernah muncul di laporan periode
// mana pun). ID baris lama berformat FR-<epoch ms>, jadi tanggalnya bisa
// dipulihkan.
//
// HANYA mengisi sel Tanggal yang kosong - tidak pernah menimpa tanggal yang
// sudah ada. Idempoten, aman dijalankan berulang. Dipanggil dari editor Apps
// Script (owner), tidak bisa diakses dari web app.
//
// CATATAN: timestamp ID adalah saat baris DIBUAT (bukan saat transaksi),
// sehingga ke-45 baris akan jatuh pada hari yang sama (impor massal).
// Bila tanggal jual sesungguhnya diketahui, lebih akurat isi manual di sheet.
function isiTanggalPenjualanDariId() {
  var ss = getSpreadsheet();
  var sheet = ss.getSheetByName('Penjualan');
  if (!sheet) return { status: 'error', message: 'Sheet Penjualan tidak ditemukan' };
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return { status: 'success', message: 'Tidak ada baris data.', diisi: 0 };

  var lastCol = sheet.getLastColumn();
  var head = sheet.getRange(1, 1, 1, lastCol).getValues()[0]
    .map(function (h) { return String(h || '').trim().toLowerCase(); });
  var idxId = 0;
  var idxTgl = head.indexOf('tanggal');
  if (idxTgl === -1) return { status: 'error', message: 'Kolom Tanggal tidak ditemukan' };

  var n = lastRow - 1;
  var idCol = sheet.getRange(2, idxId + 1, n, 1).getValues();
  var tglRange = sheet.getRange(2, idxTgl + 1, n, 1);
  var tglCol = tglRange.getValues();

  var diisi = 0, dilewatiBukanFormatFR = 0;
  for (var i = 0; i < n; i++) {
    var sudah = tglCol[i][0];
    if (sudah !== '' && sudah !== null && sudah !== undefined && !(sudah instanceof Date && isNaN(sudah.getTime()))) continue;
    var id = String(idCol[i][0] || '').trim();
    var m = id.match(/^FR-(\d{13})$/);
    if (!m) { if (id) dilewatiBukanFormatFR++; continue; }
    // Epoch ms -> tanggal kalender Asia/Jakarta (UTC+7), disimpan sebagai Date
    // tengah hari UTC supaya tampil tepat pada tanggal yang sama di sheet.
    var jkt = new Date(Number(m[1]) + 7 * 3600 * 1000);
    tglRange.getCell(i + 1, 1).setValue(
      new Date(Date.UTC(jkt.getUTCFullYear(), jkt.getUTCMonth(), jkt.getUTCDate()))
    );
    diisi++;
  }
  return {
    status: 'success',
    diisi: diisi,
    dilewatiBukanFormatFR: dilewatiBukanFormatFR,
    message: 'Tanggal diisi pada ' + diisi + ' baris' +
      (dilewatiBukanFormatFR ? ', ' + dilewatiBukanFormatFR + ' baris ID-nya bukan format FR-<epoch> dan dilewati' : '') + '.'
  };
}

// ============================================================
// TANGGAL - HELPERS (aman untuk Date sheet & teks dd/mm/yyyy)
// ============================================================
// Filter periode memakai key string 'yyyy-MM-dd' (bukan objek Date) agar
// perbandingan bebas pergeseran timezone: new Date('yyyy-MM-ddT00:00:00')
// di Apps Script dievaluasi sebagai UTC, sehingga membandingkan Date
// membuat transaksi di tanggal batas bisa terlewat/tergandung sehari.
function _normDateKey(value) {
  var s = String(value || '').trim();
  var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return '';
  var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
  return y + '-' + ('0' + mo).slice(-2) + '-' + ('0' + d).slice(-2);
}

// Membaca sel tanggal sheet yang bisa berupa objek Date atau teks
// ('yyyy-MM-dd' maupun 'dd/MM/yyyy' hasil setelan locale). Return '' bila
// tidak bisa dibaca — sebelumnya new Date('dd/MM/yyyy') menghasilkan
// Invalid Date dan barisnya diam-diam dilewati dari laporan.
function _parseSheetDateKey(cell) {
  if (cell instanceof Date) {
    if (isNaN(cell.getTime())) return '';
    return Utilities.formatDate(cell, 'Asia/Jakarta', 'yyyy-MM-dd');
  }
  var s = String(cell || '').trim();
  if (!s) return '';
  var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) {
    var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      return y + '-' + ('0' + mo).slice(-2) + '-' + ('0' + d).slice(-2);
    }
    return '';
  }
  // Cabang ini hanya untuk sel bertipe TEKS. Sel tanggal asli sudah ditangani
  // di atas (objek Date) dan itu yang overwhelmingly dipakai produksi.
  //
  // Catatan: locale sheet ini menulis tanggal M/D/YYYY, jadi "9/27" berarti
  // 27 September. Versi lama mengasumsikan D/M dan hasilnya:
  //   "9/27"  -> return ''  -> BARIS DILEWATI SENYAP dari laporan
  //   "7/9"   -> 07-09      -> tertukar bulan dan hari
  // Karena angka pertama pada "9/27" bukan tanggal yang valid, disambiguate
  // dari angka mana yang melebihi 12; kalau keduanya <=12 ambil M/D sesuai
  // locale sheet.
  m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/);
  if (m) {
    var a1 = Number(m[1]), a2 = Number(m[2]), y2 = Number(m[3]);
    var d2, mo2;
    if (a1 > 12 && a2 <= 12) {
      d2 = a1; mo2 = a2;   // bukti format D/M
    } else {
      mo2 = a1; d2 = a2;   // M/D (default sesuai locale sheet)
    }
    if (mo2 >= 1 && mo2 <= 12 && d2 >= 1 && d2 <= 31) {
      return y2 + '-' + ('0' + mo2).slice(-2) + '-' + ('0' + d2).slice(-2);
    }
  }
  return '';
}

// Menggeser key tanggal 'yyyy-MM-dd' sebanyak days (bisa negatif).
// Aritmetika via Date.UTC supaya bebas timezone (Aritmetika Date lokal
// di Apps Script bisa bergeser sehari).''
function _shiftDateKey(key, days) {
  var m = String(key || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  var t = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  t.setUTCDate(t.getUTCDate() + Number(days || 0));
  return t.getUTCFullYear() + '-' + ('0' + (t.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + t.getUTCDate()).slice(-2);
}

// Selisih hari antara dua key 'yyyy-MM-dd' (b - a).
function _diffDaysKey(a, b) {
  var ma = String(a || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  var mb = String(b || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!ma || !mb) return 0;
  return Math.round((Date.UTC(Number(mb[1]), Number(mb[2]) - 1, Number(mb[3])) - Date.UTC(Number(ma[1]), Number(ma[2]) - 1, Number(ma[3]))) / 86400000);
}

// ============================================================
// GET SPREADSHEET (Mendukung Multi-Environment)
// ============================================================
function getActiveSheetId() {
  var sheetId = (ACTIVE_ENV === 'PROD') ? SHEET_ID_PROD : SHEET_ID_DEV;
  Logger.log('DEBUG getActiveSheetId: ACTIVE_ENV=' + ACTIVE_ENV + ', returning: ' + sheetId);
  return sheetId;
}

var __ssCache = null;

function getSpreadsheet() {
  try {
    if (__ssCache) return __ssCache; // cache dalam satu eksekusi script
    var sheetId = getActiveSheetId();
    Logger.log('DEBUG getSpreadsheet: Opening sheet ' + sheetId);
    __ssCache = SpreadsheetApp.openById(sheetId);
    Logger.log('DEBUG getSpreadsheet: Sheet opened successfully');
    return __ssCache;
  } catch (e) {
    Logger.log('ERROR getSpreadsheet: Failed to open - ' + e.toString());
    throw e;
  }
}

// ============================================================
// AUTO-INITIALIZE SHEETS
// ============================================================
function initSheets() {
  var ss = getSpreadsheet();
  var requiredSheets = ['Produk', 'Penjualan', 'User', 'Credit/Debit'];
  
  requiredSheets.forEach(function(sheetName) {
    var sheet = ss.getSheetByName(sheetName);
    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
      // Tambahkan setup header sesuai kebutuhan di sini...
      Logger.log('Sheet ' + sheetName + ' created di ENV: ' + ACTIVE_ENV);
    }
  });
}

// ============================================================
// GET HTML
// ============================================================
function doGet(e) {
  var page = e && e.parameter ? String(e.parameter.page || '').trim().toLowerCase() : '';
  var fileName = page === 'dashboard' ? 'DashboardStandalone' : 'landingpage';
  Logger.log('doGet: page=' + page + ', file=' + fileName);
  // Bootstrap aktivasi adapter POS sekali jalan (pasang trigger + migrasi
  // baris POS lama). Tidak pernah melempar error ke pemuatan halaman.
  if (page === 'dashboard') {
    try { _bootstrapSinkronPos(getSpreadsheet()); } catch (bootErr) { Logger.log('Bootstrap doGet skip: ' + bootErr); }
  }
  try {
    return HtmlService.createHtmlOutputFromFile(fileName)
        .setTitle(page === 'dashboard' ? 'Flourich Dashboard' : 'Flourich App')
        .addMetaTag('viewport', 'width=device-width, initial-scale=1')
        .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  } catch (error) {
    var message = String(error && error.message ? error.message : error)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    return HtmlService.createHtmlOutput(
      '<main style="font-family:Arial,sans-serif;max-width:680px;margin:48px auto;padding:24px;color:#172033">' +
      '<h1>Halaman gagal dimuat</h1>' +
      '<p>File <strong>' + fileName + '</strong> tidak dapat dibuka.</p>' +
      '<pre style="white-space:pre-wrap;background:#f1f5f9;padding:16px;border-radius:8px">' + message + '</pre>' +
      '<p>Periksa nama file, deployment, dan Execution log Apps Script.</p>' +
      '</main>'
    ).setTitle('Flourich - Error');
  }
}

// Fungsi pembantu untuk memuat DashboardStandalone
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

// URL web app yang sedang berjalan. Halaman dashboard tidak bisa membaca URL
// ini sendiri karena berjalan di iframe beda origin (googleusercontent.com),
// jadi nilainya dipakai untuk "tarik untuk menyegarkan" (muat ulang frame
// paling atas). Parameter page wajib disertakan: getUrl() hanya memberi
// alamat /exec tanpa query, sehingga tanpa ini refresh akan mendarat di
// landing page, bukan dashboard. Selalu mengembalikan string.
function getAppUrl(page) {
  try {
    var url = ScriptApp.getService().getUrl() || '';
    if (!url) return '';
    if (page) {
      url += (url.indexOf('?') === -1 ? '?' : '&') + 'page=' + encodeURIComponent(String(page));
    }
    return url;
  } catch (e) {
    return '';
  }
}

// ============================================================
// AUTHENTICATION
// ============================================================
// ============================================================
// SESSION TOKEN (keamanan: role tidak pernah dipercaya dari client)
// ============================================================
// Token disimpan di CacheService (server-side, 6 jam). Frontend TIDAK PERNAH
// mengirim role/username untuk otorisasi — hanya token. Ini menutup celah
// pemanggilan backend langsung dari console browser dengan role palsu.
var SESSION_TTL_SECONDS = 21600; // 6 jam
var ERR_UNAUTH = 'Sesi tidak valid atau telah berakhir. Silakan login kembali.';

function _createSessionToken(username, role, cabang) {
  var token = Utilities.getUuid() + '-' + Date.now();
  CacheService.getScriptCache().put(
    'sess_' + token,
    JSON.stringify({ u: String(username || ''), r: String(role || 'KASIR'), c: String(cabang || '') }),
    SESSION_TTL_SECONDS
  );
  return token;
}

// Verifikasi token -> { username, role }. Melempar Error bila tidak valid.
// Super admin ditandai flag di sheet User: kolom berjudul "Flag"/"Super Admin"
// bila ada, atau warisan lama kolom ke-4 (SUPER_ADMIN/ADMIN/YA/TRUE) selama
// kolom ke-4 itu bukan kolom Cabang.
function _verifyToken(token, needSuperAdmin) {
  var raw = CacheService.getScriptCache().get('sess_' + String(token || '').trim());
  if (!raw) throw new Error(ERR_UNAUTH);
  var sess;
  try { sess = JSON.parse(raw); } catch (e) { throw new Error(ERR_UNAUTH); }
  if (needSuperAdmin && String(sess.r || '').toUpperCase() !== 'SUPER_ADMIN') {
    throw new Error('Akses ditolak. Hanya SUPER_ADMIN yang boleh mengubah data.');
  }
  return sess;
}

// ============================================================
// CABANG: helper bersama semua modul
// ============================================================
// Role yang boleh memilih cabang sendiri. Role lain (kasir) terkunci ke
// cabang di token sesinya.
function _bolehPilihCabang(sess) {
  var r = String((sess && sess.r) || '').toUpperCase();
  return r === 'SUPER_ADMIN' || r === 'ADMIN' || r === 'OWNER';
}

// Cabang efektif untuk sebuah permintaan. '' berarti semua cabang.
function _cabangEfektif(sess, cabangFilter) {
  var sesi = String((sess && sess.c) || '').trim();
  if (!_bolehPilihCabang(sess)) return sesi;
  var minta = String(cabangFilter || '').trim();
  if (!minta) return '';
  var up = minta.toUpperCase();
  if (up === 'ALL' || up === 'SEMUA') return '';
  return minta;
}

// Indeks kolom Cabang dari baris header (0-based); -1 bila sheet belum punya.
function _idxKolomCabang(header) {
  for (var i = 0; i < header.length; i++) {
    var h = String(header[i] || '').trim().toLowerCase();
    if (h === 'cabang' || h === 'branch' || h === 'outlet') return i;
  }
  return -1;
}

// Sanitizer transport untuk google.script.run: SATU SAJA nilai ilegal
// (NaN, Infinity, Date, undefined) di dalam return value membuat Apps Script
// mengirim NULL ke withSuccessHandler — frontend menampilkan "Respons kosong
// dari server" tanpa jejak error di manapun. Bersihkan rekursif sebelum return.
function _transportSafe(val) {
  if (val === null || typeof val === 'boolean' || typeof val === 'string') return val;
  if (typeof val === 'number') return isFinite(val) ? val : 0;
  if (val instanceof Date) return Utilities.formatDate(val, 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss');
  if (Array.isArray(val)) {
    for (var a = 0; a < val.length; a++) val[a] = _transportSafe(val[a]);
    return val;
  }
  if (typeof val === 'object') {
    for (var k in val) {
      if (!Object.prototype.hasOwnProperty.call(val, k)) continue;
      if (val[k] === undefined) { val[k] = null; continue; }
      val[k] = _transportSafe(val[k]);
    }
    return val;
  }
  return null; // function/symbol dll — ilegal bagi transport
}

// Wrapper agar semua fungsi ber-token punya penanganan error yang konsisten
function _guardToken(fn) {
  try {
    return _transportSafe(fn());
  } catch (e) {
    var msg = String(e && e.message || e);
    if (msg.indexOf(ERR_UNAUTH) !== -1 || msg.indexOf('Akses ditolak') !== -1) {
      return { status: 'error', auth: false, message: msg };
    }
    return _transportSafe({ status: 'error', message: msg });
  }
}

// Angka aman dari sel sheet: sel berisi teks/kosong -> 0 (bukan NaN).
function _num(v) {
  var n = Number(v);
  return isFinite(n) ? n : 0;
}

function checkLogin(username, password){
  // Kredensial kosong tidak pernah sah. Dulu baris kosong/tanpa password di
  // sheet User bisa cocok dengan ("","") dan mengeluarkan token tanpa akun
  // nyata. Frontend sudah menolaknya, tapi server tidak boleh bergantung itu.
  var userInput = String(username || '').trim();
  var passInput = String(password || '');
  if (!userInput || !passInput) {
    return { status: "error", message: "Username dan password wajib diisi" };
  }
  try {
    var ss = getSpreadsheet();
    var sheet = ss.getSheetByName('User');

    if (!sheet){
      // Tidak ada fallback kredensial hardcoded (keamanan).
      // Buat sheet User di spreadsheet (kolom: Username | Password | Role).
      return { status: "error", message: "Sheet User tidak ditemukan di spreadsheet. Hubungi admin untuk setup." };
    }

    var values = sheet.getDataRange().getValues();
    if (!values || !values.length) {
      return { status: "error", message: "Sheet User kosong" };
    }
    var header = values[0].map(function (h) { return String(h || '').trim().toLowerCase(); });
    var idxUser = header.indexOf('username') !== -1 ? header.indexOf('username') : 0;
    var idxPass = header.indexOf('password') !== -1 ? header.indexOf('password') : 1;
    var idxRole = header.indexOf('role') !== -1 ? header.indexOf('role') : 2;
    var idxCabang = header.indexOf('cabang');
    // Kolom flag opsional: kalau sheet sudah pakai kolom Cabang, penanda SUPER_ADMIN
    // tidak boleh lagi bergantung pada posisi kolom ke-4.
    var idxFlag = -1;
    ['flag', 'super admin', 'superadmin'].forEach(function (nama) {
      var pos = header.indexOf(nama);
      if (pos !== -1 && idxFlag === -1) idxFlag = pos;
    });

    for (var i = 1; i < values.length; i++){
      var row = values[i];
      var u = String(row[idxUser] || '').trim();
      var p = String(row[idxPass] || '').trim();
      // Baris kosong / tanpa password bukan akun: jangan pernah dianggap cocok.
      if (!u || !p) continue;
      var r = String(row[idxRole] || 'KASIR').trim().toUpperCase();
      var c = idxCabang !== -1 ? String(row[idxCabang] || '').trim() : '';

      // Prioritas penanda SUPER_ADMIN: kolom Flag khusus -> warisan kolom ke-4
      // (hanya bila kolom ke-4 bukan Cabang). Kolom Cabang sendiri tidak pernah
      // dibaca sebagai flag.
      var nilaiFlag = '';
      if (idxFlag !== -1) nilaiFlag = String(row[idxFlag] || '').trim().toUpperCase();
      else if (idxCabang === -1) nilaiFlag = String(row[3] || '').trim().toUpperCase();
      if (nilaiFlag === 'SUPER_ADMIN' || nilaiFlag === 'ADMIN' || nilaiFlag === 'YA' || nilaiFlag === 'TRUE') r = 'SUPER_ADMIN';

      if (u.toLowerCase() === userInput.toLowerCase() && p === passInput){
        var token = _createSessionToken(u, r, c);
        return { status: "success", username: u, role: r, cabang: c, token: token, env: ACTIVE_ENV };
      }
    }
    return { status: "error", message: "Username atau password salah" };
  } catch (e) {
    return { status: "error", message: e.toString() };
  }
}

// Catatan: _requireSuperAdmin(role) LAMA dihapus — role dari client tidak
// dianggap bukti. Semua otorisasi kini lewat _verifyToken(token, true).

// Hapus token sesi dari cache (dipakai saat logout dari dashboard).
function revokeSessionToken(token) {
  try {
    var key = 'sess_' + String(token || '').trim();
    if (String(token || '').trim()) CacheService.getScriptCache().remove(key);
    return { status: 'success' };
  } catch (e) {
    return { status: 'error', message: e.toString() };
  }
}

function _ensurePenjualanHppColumns(ss) {
  var sheet = ss.getSheetByName('Penjualan');
  if (!sheet) return { sheet: null, idxVolume: -1, idxHppSat: -1 };
  var lastCol = sheet.getLastColumn();
  var head = lastCol >= 1 ? sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h || '').trim(); }) : [];
  var lower = head.map(function (h) { return h.toLowerCase(); });
  var idxVolume = lower.indexOf('volume (ml)');
  var idxHppSat = lower.indexOf('hpp satuan');
  // Tambah kolom Volume (ml) + HPP Satuan tepat setelah "Nama Produk"
  // agar skema lama (ID|Tanggal|Nama|Jumlah|Total Harga|Metode|Uang|Kembali|Modal|Biaya|Laba) tetap utuh di posisinya.
  if (idxVolume === -1 || idxHppSat === -1) {
    var idxNama = lower.indexOf('nama produk') !== -1 ? lower.indexOf('nama produk') : 2;
    if (idxVolume === -1) {
      // Signature GAS: insertColumnsAfter(columnPosition, howMany) — howMany WAJIB
      sheet.insertColumnsAfter(idxNama + 1, 1);
      sheet.getRange(1, idxNama + 2).setValue('Volume (ml)');
      sheet.getRange(1, idxNama + 2).setFontWeight('bold');
    }
    if (idxHppSat === -1) {
      var lower2 = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (h) { return String(h || '').trim().toLowerCase(); });
      var idxNama2 = lower2.indexOf('nama produk') !== -1 ? lower2.indexOf('nama produk') : 2;
      sheet.insertColumnsAfter(idxNama2 + 2, 1);
      sheet.getRange(1, idxNama2 + 3).setValue('HPP Satuan');
      sheet.getRange(1, idxNama2 + 3).setFontWeight('bold');
    }
    head = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (h) { return String(h || '').trim(); });
    lower = head.map(function (h) { return h.toLowerCase(); });
    idxVolume = lower.indexOf('volume (ml)');
    idxHppSat = lower.indexOf('hpp satuan');
  }
  return { sheet: sheet, idxVolume: idxVolume, idxHppSat: idxHppSat };
}
// ============================================================
// CABANG: kolom Penjualan & daftar cabang
// ============================================================

// Pastikan sheet Penjualan punya kolom "Cabang" di ujung kanan (idempotent).
// Sengaja di ujung kanan supaya posisi 13 kolom skema v2 tidak bergeser.
// Return: nomor kolom 1-based (0 bila tidak bisa).
function _ensurePenjualanCabangColumn(ss) {
  var sheet = ss.getSheetByName('Penjualan');
  if (!sheet) return 0;
  var lastCol = sheet.getLastColumn();
  if (lastCol < 1) return 0;
  var head = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
    return String(h || '').trim().toLowerCase();
  });
  var idx = head.indexOf('cabang');
  if (idx === -1) {
    sheet.getRange(1, lastCol + 1).setValue('Cabang').setFontWeight('bold');
    idx = lastCol; // 0-based: kolom baru tepat setelah kolom terakhir
  }
  return idx + 1;
}

// Daftar nama cabang untuk pemilih di dashboard: gabungan kolom Cabang di
// sheet Penjualan dan sheet User, unik dan terurut.
function getDaftarCabang(token) {
  return _guardToken(function () {
    var sess = _verifyToken(token, false);
    var nama = {};
    var ss = getSpreadsheet();

    function cariKolom(sheet) {
      if (!sheet) return -1;
      var lebar = sheet.getLastColumn();
      if (lebar < 1) return -1;
      // Pakai helper yang sama dengan modul lain: kolom bisa bernama
      // Cabang / Branch / Outlet.
      return _idxKolomCabang(sheet.getRange(1, 1, 1, lebar).getValues()[0]);
    }

    var sudahAda = {};
    function kumpulkan(sheet, idxNol) {
      if (!sheet || idxNol < 0) return;
      var baris = sheet.getLastRow() - 1;
      if (baris < 1) return;
      var nilai = sheet.getRange(2, idxNol + 1, baris, 1).getValues();
      for (var i = 0; i < nilai.length; i++) {
        var v = String(nilai[i][0] || '').trim();
        if (!v) continue;
        // "Cabang A" dan "cabang a" adalah cabang yang sama: simpan satu
        // ejaan saja supaya dropdown tidak menampilkan duplikat.
        var kunci = v.toLowerCase();
        if (!sudahAda[kunci]) { sudahAda[kunci] = true; nama[v] = true; }
      }
    }

    var punyaKolomCabangPenjualan = false;
    // Gabungan cabang dari SEMUA sheet terkait: cabang yang hanya dipakai di
    // Produk atau Credit/Debit tetap harus muncul di dropdown modul.
    var SHEET_CABANG = ['Penjualan', 'Credit/Debit', 'Produk', 'User', 'Bahan', 'Stok Bahan'];
    for (var si = 0; si < SHEET_CABANG.length; si++) {
      var namaSheet = SHEET_CABANG[si];
      try {
        var idxCabangSheet = cariKolom(ss.getSheetByName(namaSheet));
        if (namaSheet === 'Penjualan') punyaKolomCabangPenjualan = idxCabangSheet !== -1;
        kumpulkan(ss.getSheetByName(namaSheet), idxCabangSheet);
      } catch (e) { Logger.log('getDaftarCabang ' + namaSheet + ': ' + e); }
    }

    return {
      status: 'success',
      daftar: Object.keys(nama).sort(),
      punyaKolomCabangPenjualan: punyaKolomCabangPenjualan,
      cabangSesi: String((sess && sess.c) || ''),
      role: String((sess && sess.r) || '')
    };
  });
}

function getReportByDateRange(token, startDate, endDate, cabangFilter) {
  return _guardToken(function () {
    var sess = _verifyToken(token, false);
    // Filter cabang: kasir terkunci ke cabang di token-nya (parameter
    // diabaikan). Role admin/owner boleh memilih cabang lain, atau '' / 'ALL'
    // untuk semua cabang.
    var filterCabang = _cabangEfektif(sess, cabangFilter);
    var filterCabangLower = filterCabang.toLowerCase();
    var ss = getSpreadsheet();
    var sheet = ss.getSheetByName('Penjualan');
    if (!sheet) {
        return { status: 'success', data: [], totalTransaksi: 0, omsetKotor: 0, prevOmsetKotor: 0, prevLabaBersih: 0, prevRange: null, labaKotor: 0, labaBersih: 0 };
    }

    // Migrasi kolom Volume (ml) & HPP Satuan (sekali, idempotent) SEBELUM data dibaca
    var pj = _ensurePenjualanHppColumns(ss);
    var values = sheet.getDataRange().getValues();

    // Auto-detect column indices from header
    var header = values[0] || [];
    var headerLower = header.map(function(h) { return String(h || '').toLowerCase(); });

    var idxTx = -1, idxTgl = -1, idxProduk = -1, idxJumlah = -1, idxHarga = -1;
    var idxTotalHarga = -1, idxMetode = -1, idxLaba = -1, idxVolume = -1;
    var idxHppSatuan = -1;
    var idxCabang = -1;
    var idxHPP = -1; // hanya untuk fallback legacy sheet tanpa kolom Modal
    // Kolom Modal dibaca via DUA index terpisah, bukan satu idxHPP untuk dua
    // kolom sekaligus.
    // Sebelumnya 'if (h.includes("modal")) idxHPP = hIdx' menerima keduanya,
    // jadi kolom yang terbaca murni tergantung urutan kolom di-sheet:
    // header "Revisi Modal" (selalu paling kanan) menimpa "Modal" klasik.
    var idxModal = -1;      // header persis "modal"
    var idxRevisi = -1;     // header persis "revisi modal"

    for (var hIdx = 0; hIdx < headerLower.length; hIdx++) {
      var h = headerLower[hIdx];
      if (h.includes('id') && h.includes('transaksi')) idxTx = hIdx;
      if (h.includes('tanggal')) idxTgl = hIdx;
      if (h.includes('produk') || h.includes('nama produk')) idxProduk = hIdx;
      if (h.includes('jumlah') && !h.includes('kembali')) idxJumlah = hIdx;
      if (h.includes('harga satuan') || (h.includes('harga') && !h.includes('total'))) idxHarga = hIdx;
      if (h.includes('total') && h.includes('harga')) idxTotalHarga = hIdx;
      if (h.includes('metode') || h.includes('pembayaran')) idxMetode = hIdx;
      if (h.includes('hpp') && h.includes('satuan')) idxHppSatuan = hIdx;
      // Kolom Modal dari sheet Penjualan: "Modal" (baris lama) dan "Revisi
      // Modal" (hasil backfill) dipetakan terpisah lalu digabung dengan
      // prioritas Revisi, fallback Modal klasik. Jangan kembali ke satu
      // matcher 'includes("modal")' — itu membuat pemilihan kolom bergantung
      // pada urutan header sheet (last-write-wins).
      if (h === 'modal') idxModal = hIdx;
      if (h === 'revisi modal') idxRevisi = hIdx;
      // Fallback legacy (sheet TIDAK punya kolom Modal sama sekali): pakai
      // kolom hpp/biaya pertama yang bukan HPP Satuan. Karena sudah di-guard
      // dgn kedua matcher persis di atas, aturan ini tidak bisa menimpa
      // "Modal"/"Revisi Modal" lagi.
      if ((h.includes('hpp') || h.includes('biaya')) && !h.includes('satuan')
        && idxModal === -1 && idxRevisi === -1) idxHPP = hIdx;
      if (h.includes('laba') || h.includes('bersih')) idxLaba = hIdx;
      if (h.includes('volume')) idxVolume = hIdx;
      if (h === 'cabang' || h === 'branch' || h === 'outlet') idxCabang = hIdx;
    }

    // Kolom Cabang belum ada di sheet (data lama) -> filter tidak bisa
    // diterapkan. Tampilkan semua baris daripada dashboard kasir kosong;
    // filter otomatis aktif begitu kolom Cabang terisi.
    var pakaiFilterCabang = filterCabangLower !== '' && idxCabang !== -1;

    // Fallback ke index standard jika tidak ketemu
    if (idxTx === -1) idxTx = 0;
    if (idxTgl === -1) idxTgl = 1;
    if (idxProduk === -1) idxProduk = 2;
    if (idxJumlah === -1) idxJumlah = 4;

    // idxModal/idxRevisi TIDAK dipasangkan fallback posisi: dua-duanya -1
    // berarti sheet tidak punya kolom modal -> rowHPP = 0 dan rantai fallback
    // HPP di bawah (HPP Satuan > master > tabel referensi) yang menangani.
    if (idxTotalHarga === -1) idxTotalHarga = 6;
    if (idxMetode === -1) idxMetode = 7;
    if (idxLaba === -1) idxLaba = 9;

    var startKey = _normDateKey(startDate);
    var endKey = _normDateKey(endDate);

    // Periode pembanding untuk badge delta hero: durasi sama, tepat
    // sebelum periode terpilih (mis. 1–22 Sep -> 10–31 Agu).
    var prevStartKey = '', prevEndKey = '', prevGrossTotal = 0, prevTotalHPP = 0;
    if (startKey && endKey && startKey <= endKey) {
      var durDays = _diffDaysKey(startKey, endKey) + 1;
      prevStartKey = _shiftDateKey(startKey, -durDays);
      prevEndKey = _shiftDateKey(endKey, -durDays);
    }

    var productMap = {}, chartMap = { 'Cash': 0, 'QRIS': 0 }, detailData = [];
    var txCount = 0, grossTotal = 0, totalHPP = 0, totalQtyTerjual = 0;
    var seenTx = {};
    // ID transaksi terakhir yang tidak kosong + tanggalnya. Dipakai untuk
    // mewarisi ID ke baris lanjutan checkout multi-item (lihat guard di bawah).
    var idTerakhir = '';
    var tanggalIdTerakhir = '';
    var masterHppMap = _readMasterHppMap(ss);

    for (var i = 1; i < values.length; i++) {
      var row = values[i];

      // Filter cabang: baris tanpa cabang TIDAK ikut tampil saat filter aktif,
      // supaya data satu cabang tidak bocor ke cabang lain (termasuk angka
      // periode pembanding untuk badge delta).
      if (pakaiFilterCabang) {
        var cabangBaris = idxCabang !== -1 ? String(row[idxCabang] || '').trim().toLowerCase() : '';
        if (cabangBaris !== filterCabangLower) continue;
      }

      var idTx = row[idxTx];
      var tanggalCell = row[idxTgl];
      var namaProduk = String(row[idxProduk] || '').trim();
      var metode = String(row[idxMetode] || '').trim();
      // Prioritas HPP baris: Revisi Modal (backfill) dulu, fallback Modal
      // klasik. Kosong/nol keduanya -> 0, ditangani rantai fallback di bawah.
      var rowHPP = idxRevisi !== -1 && _num(row[idxRevisi]) > 0 ? _num(row[idxRevisi])
        : (idxModal !== -1 ? _num(row[idxModal]) : 0);
      if (rowHPP === 0 && idxHPP !== -1) rowHPP = _num(row[idxHPP]);
      var rowVol = (pj.idxVolume !== -1) ? _num(row[pj.idxVolume]) : 0;
      var rowHppSat = (pj.idxHppSat !== -1) ? _num(row[pj.idxHppSat]) : 0;
      var jumlahRaw = _num(row[idxJumlah]);

      // JARING PENGAMAN LEGACY: baris gaya-POS seharusnya sudah dikonversi
      // ke skema v2 oleh adapter (trigger sinkronBarisPosOnChange / migrasi
      // migrasiBarisPosKeV2). Tafsir ulang tetap dipertahankan agar laporan
      // tetap akurat bila ada baris POS yang lolos sebelum trigger terpasang.
      var isNumericMetode = /^-?\d+([.,]\d+)?$/.test(metode);
      var posStyle = pj.idxVolume !== -1 && pj.idxHppSat !== -1
        && jumlahRaw <= 0 && rowVol >= 1 && rowHppSat > 0
        && (metode === '' || isNumericMetode);

      var jumlah, totalHarga, hppBaris;
      if (posStyle) {
        jumlah = rowVol;
        metode = ''; // kolom Metode baris POS berisi angka kembalian, bukan metode — biarkan kosong, jangan mengarang CASH
        totalHarga = rowHppSat; // subtotal BARIS (bukan Total Harga kolom, itu uang dibayar tx)
        // Modal & HPP Satuan baris POS berisi OMZET (bukan biaya) -> jangan
        // dipakai sebagai HPP; pakai master produk, fallback tabel referensi.
        var hppSatuanPos = _hppDariMap(masterHppMap, namaProduk)
          || getHppRate(namaProduk, _extractVolumeFromName(namaProduk) || 250);
        hppBaris = hppSatuanPos * jumlah;
      } else {
        jumlah = jumlahRaw;
        var hargaSatuan = idxHarga !== -1 ? _num(row[idxHarga]) : 0;
        var totalHargaSheet = idxTotalHarga !== -1 ? _num(row[idxTotalHarga]) : 0;
        totalHarga = hargaSatuan > 0 && jumlah > 0 ? hargaSatuan * jumlah : totalHargaSheet;
        // HPP penjualan baris (biaya barang yang TERJUAL, bukan nilai stok):
        // Modal lama > HPP Satuan (transaksi baru) > master produk > tabel referensi.
        var hppSatuanRow = rowHppSat > 0 ? rowHppSat
          : (_hppDariMap(masterHppMap, namaProduk) || getHppRate(namaProduk, rowVol || _extractVolumeFromName(namaProduk) || 250));
        hppBaris = rowHPP > 0 ? rowHPP : hppSatuanRow * jumlah;
      }

      // Skip baris rusak: Jumlah 0/teks membuat pembagian harga menghasilkan
      // Infinity/NaN yang meng-null-kan seluruh respons transport GAS.
      //
      // ID Transaksi TIDAK lagi jadi syarat sah baris. Checkout kasir
      // multi-item boleh menulis ID hanya di baris pertama (atau sel ID
      // digabung), sehingga baris item ke-2..n ber-ID kosong. Dulu baris itu
      // dibuang -> omset, qty, dan detail satu checkout menyusut jadi 1 item.
      // Sekarang baris lanjutan mewarisi ID transaksi terakhir di atasnya.
      if (!namaProduk || jumlah <= 0) continue;
      var rowKey = _parseSheetDateKey(tanggalCell);
      if (!rowKey) continue;
      // ID hanya diwarisi dalam tanggal yang sama: satu checkout tidak pernah
      // melewati pergantian hari, jadi baris tanpa ID di hari lain tidak boleh
      // menempel ke transaksi sebelumnya.
      var idTxBaris = String(idTx || '').trim();
      if (idTxBaris) { idTerakhir = idTxBaris; tanggalIdTerakhir = rowKey; }
      var idWarisan = (idTerakhir && tanggalIdTerakhir === rowKey) ? idTerakhir : '';
      if (startKey && rowKey < startKey) {
        // Baris sebelum periode terpilih tapi masuk periode pembanding
        // tetap dihitung omsetnya untuk badge naik/turun di hero.
        if (prevStartKey && rowKey >= prevStartKey && rowKey <= prevEndKey) {
          prevGrossTotal += totalHarga;
          prevTotalHPP += hppBaris;
        }
        continue;
      }
      if (endKey && rowKey > endKey) continue;

      // Total transaksi = jumlah ID transaksi UNIK (bukan baris).
      // Urutan fallback: ID baris sendiri -> ID terakhir yang sah -> kunci
      // sintetis per baris, supaya baris tanpa ID sama sekali tetap terhitung
      // dan omset tidak pernah diam-diam jadi nol.
      var txKey = idTxBaris || idWarisan || ('__tanpa_id__' + i);
      if (!seenTx[txKey]) { seenTx[txKey] = true; txCount++; }
      totalQtyTerjual += jumlah;
      grossTotal += totalHarga;
      totalHPP += hppBaris;

      detailData.push({
        tanggal: rowKey,
        namaProduk: namaProduk,
        harga: jumlah > 0 ? totalHarga / jumlah : 0, // harga satuan aman
        jumlah: jumlah,
        total: totalHarga,
        metode: metode
      });

      // Deteksi metode pembayaran
      var metodeKey = metode.toUpperCase().includes('QR') ? 'QRIS' : 'Cash';
      chartMap[metodeKey] += totalHarga;

      // Map untuk Top Produk
      if (!productMap[namaProduk]) {
        productMap[namaProduk] = { nama: namaProduk, qty: 0, omset: 0, metodeCount: {} };
      }
      productMap[namaProduk].qty += jumlah;
      productMap[namaProduk].omset += totalHarga;
      if (!productMap[namaProduk].metodeCount[metodeKey]) {
        productMap[namaProduk].metodeCount[metodeKey] = 0;
      }
      productMap[namaProduk].metodeCount[metodeKey] += 1;
    }

    var topProducts = [];
    Object.keys(productMap).forEach(function(key) {
      var item = productMap[key];
      var dominantMethod = 'Cash';
      var dominantCount = 0;
      Object.keys(item.metodeCount).forEach(function(method) {
        if (item.metodeCount[method] > dominantCount) {
          dominantMethod = method;
          dominantCount = item.metodeCount[method];
        }
      });
      topProducts.push({
        nama: item.nama,
        qty: item.qty,
        omset: item.omset,
        metodeDominan: dominantMethod
      });
    });

    topProducts.sort(function(a, b) {
      return b.omset - a.omset;
    });

    // Hitung KPI Credit/Debit berdasarkan kolom Jenis.
    // Dibaca sekali pada rentang gabungan (periode pembanding + periode
    // terpilih) lalu dipartisi per baris, sehingga laba bersih periode
    // pembanding untuk badge delta bisa dihitung tanpa baca sheet ekstra.
    //
    // Declare di luar try: kalau pembacaan gagal, nilainya tetap 0 dan
    // kolom peringatan tetap terkirim ke dashboard. Variabel yang di-declare
    // di dalam try akan hilang bersama error-nya sehingga dashboard tidak
    // bisa membedakan "tidak ada biaya" dari "gagal baca".
    var biayaOperasional = 0;
    var bebanNonOperasional = 0;
    var pendapatanLain = 0;
    var inventori = 0;
    var campuran = 0;
    var pendanaanModal = 0;
    var gajiKaryawan = 0;
    var tidakDikenali = 0;
    var perluTindakLanjut = [];
    var kolomJenisHilang = false;
    var cdGagalDibaca = false;
    var prevBiayaOperasional = 0, prevBebanNonOperasional = 0, prevPendapatanLain = 0;
    try {
      var cdBounds = [prevStartKey, startKey].filter(Boolean).sort();
      var cdItems = _readCreditDebitItems(ss, cdBounds[0] || '', endKey || '', pakaiFilterCabang ? filterCabang : '');
      var aggCd = _agregasiKpiCd(cdItems, startKey, endKey, prevStartKey, prevEndKey);
      biayaOperasional = aggCd.biayaOperasional;
      bebanNonOperasional = aggCd.bebanNonOperasional;
      pendapatanLain = aggCd.pendapatanLain;
      inventori = aggCd.inventori;
      campuran = aggCd.campuran;
      pendanaanModal = aggCd.pendanaanModal;
      gajiKaryawan = aggCd.gajiKaryawan || 0;
      tidakDikenali = aggCd.tidakDikenali;
      perluTindakLanjut = aggCd.tidakDikenaliDetail;
      kolomJenisHilang = aggCd.kolomJenisHilang;
      prevBiayaOperasional = aggCd.prevBiayaOperasional;
      prevBebanNonOperasional = aggCd.prevBebanNonOperasional;
      prevPendapatanLain = aggCd.prevPendapatanLain;
    } catch (e) {
      cdGagalDibaca = true;
      Logger.log('ERROR hitung credit/debit: ' + e.toString());
    }

    // Baris yang belum terkategori sengaja TIDAK diasumsikan masuk kategori
    // manapun. Nilainya tidak masuk Laba Bersih, tapi tetap ditampilkan agar
    // selisihnya kelihatan dan bisa ditindaklanjuti.
    if (kolomJenisHilang) {
      Logger.log('[KPI-CD] PERINGATAN: sheet Credit/Debit tidak punya kolom "Jenis". ' +
        'Semua baris dianggap tidak terkategori dan TIDAK masuk Laba Bersih.');
    }
    if (perluTindakLanjut.length) {
      Logger.log('[KPI-CD] ' + perluTindakLanjut.length + ' baris belum terkategori, ' +
        'total belum masuk Laba Bersih: Rp' + tidakDikenali);
      for (var u = 0; u < perluTindakLanjut.length; u++) {
        var ub = perluTindakLanjut[u];
        Logger.log('  ' + ub.tanggal + ' Rp' + ub.nominal +
          ' | Jenis="' + ub.jenis + '" (' + ub.alasan + ') | ' + ub.kategori);
      }
    }

    // Rumus final (lihat blok "KPI CREDIT/DEBIT" di atas untuk alasannya).
    // Penjualan Bersih = Gross Sales; tidak ada diskon/refund di sistem ini.
    var penjualanBersihTotal = penjualanBersih(grossTotal);
    var labaKotor = penjualanBersihTotal - totalHPP;
    var netTotal = _labaBersihFrom({
      omsetKotor: penjualanBersihTotal,
      totalHPP: totalHPP,
      pendapatanLain: pendapatanLain,
      biayaOperasional: biayaOperasional,
      bebanNonOperasional: bebanNonOperasional
    });

    // Laba bersih periode pembanding memakai rumus yang PERSIS sama.
    var prevPenjualanBersih = penjualanBersih(prevGrossTotal);
    var prevNetTotal = _labaBersihFrom({
      omsetKotor: prevPenjualanBersih,
      totalHPP: prevTotalHPP,
      pendapatanLain: prevPendapatanLain,
      biayaOperasional: prevBiayaOperasional,
      bebanNonOperasional: prevBebanNonOperasional
    });
    var topProduct = topProducts[0] || null;

    return {
      status: 'success',
      cabangAktif: filterCabang,
      filterCabangAktif: pakaiFilterCabang,
      data: detailData,
      totalTransaksi: txCount,
      totalQtyTerjual: totalQtyTerjual,
      omsetKotor: penjualanBersihTotal,
      penjualanBersih: penjualanBersihTotal,
      prevOmsetKotor: prevGrossTotal,
      prevLabaBersih: prevNetTotal,
      prevRange: (prevStartKey && prevEndKey) ? { start: prevStartKey, end: prevEndKey } : null,
      totalHPP: totalHPP,
      // Kartu KPI "Pengeluaran" berlabel "Biaya operasional tercatat",
      // jadi isinya Biaya Operasional saja (bukan jumlah semua bucket).
      totalPengeluaran: biayaOperasional,
      totalBiayaOperasional: biayaOperasional,
      totalBebanNonOperasional: bebanNonOperasional,
      totalPemasukanLain: pendapatanLain,
      labaKotor: labaKotor,
      labaBersih: netTotal,
      // Rincian Credit/Debit. inventori/campuran/tidakDikenali TIDAK
      // pernah jadi input labaBersih - hanya untuk rekonsiliasi.
      rincianCreditDebit: {
        inventori: inventori,
        campuran: campuran,
        pendanaanModal: pendanaanModal,
        gajiKaryawan: gajiKaryawan,
        tidakDikenali: tidakDikenali,
        kolomJenisHilang: kolomJenisHilang,
        gagalDibaca: cdGagalDibaca
      },
      perluTindakLanjut: perluTindakLanjut,
      topProducts: topProducts.slice(0, 5),
      topProductName: topProduct ? topProduct.nama : '',
      topProductQty: topProduct ? topProduct.qty : 0,
      chartData: [{ kategori: 'Cash', omset: chartMap['Cash'] }, { kategori: 'QRIS', omset: chartMap['QRIS'] }]
    };
  });
}

// ============================================================
// ADD PENJUALAN
// ============================================================
function addPenjualan(token, data) {
  return _guardToken(function () {
    var sess = _verifyToken(token, false);
    data = data || {};
    // Cabang transaksi: kasir mengikuti cabang di token, SUPER_ADMIN boleh
    // mengirim cabang eksplisit lewat data.cabang.
    var cabangSesiAdd = String((sess && sess.c) || '').trim();
    var isSuperAdd = String((sess && sess.r) || '').toUpperCase() === 'SUPER_ADMIN';
    var cabangData = String(data.cabang || '').trim();
    var cabangSimpan = (isSuperAdd && cabangData) ? cabangData : cabangSesiAdd;
    var ss = getSpreadsheet();
    var sheet = ss.getSheetByName('Penjualan');
    if (!sheet) return { status: 'error', message: "Sheet Penjualan tidak ditemukan" };

    var now = new Date();
    // Tanggal & jam mengikuti aplikasi POS (datetime): tanggal terpilih + jam saat input
    var tanggal = data.tanggal ? new Date(data.tanggal + 'T00:00:00') : new Date();
    if (data.tanggal) tanggal.setHours(now.getHours(), now.getMinutes(), now.getSeconds(), 0);
    var namaProduk = String(data.namaProduk || '').trim();
    var harga = Number(data.harga || 0);
    // Default 1 HANYA bila kolom benar-benar kosong. Jangan pakai
    // 'Number(x || 1)': angka 0 yang falsy ikut jadi 1 sehingga penjualan
    // qty 0 diam-diam tercatat sebagai 1 unit.
    var jumlah = (data.jumlah === undefined || data.jumlah === null || data.jumlah === '')
      ? 1
      : Number(data.jumlah);
    var volume = Number(data.volume || 250);
    var metodeRaw = String(data.metode || 'Cash').trim();
    // Hanya CASH / QRIS yang diterima (mengikuti gaya POS)
    var metode = (metodeRaw.toUpperCase().indexOf('QR') !== -1) ? 'QRIS' : 'CASH';

    if (!namaProduk) return { status: 'error', message: 'Nama produk wajib diisi' };
    if (harga <= 0) return { status: 'error', message: 'Harga harus lebih dari 0' };
    // isFinite menolak NaN (mis. jumlah = "abc") yang lolos dari perbandingan <= 0.
    if (!isFinite(jumlah) || jumlah <= 0) return { status: 'error', message: 'Jumlah harus lebih dari 0' };

    var totalHarga = harga * jumlah;
    // HPP satuan: master produk dulu, fallback tabel referensi nama+volume.
    // Ditulis ke sheet (kolom HPP Satuan) agar laporan historis tetap akurat
    // walau master berubah di masa depan.
    var hpp = _resolveHpp(getSpreadsheet(), namaProduk, volume);
    var totalHPP = hpp * jumlah;
    var laba = totalHarga - totalHPP;

    // TRX ID mengikuti format aplikasi POS: FR-<timestamp milidetik>
    // Cek unik cukup baca kolom A saja (bukan seluruh 11 kolom sheet)
    var existingIds = {};
    var lastRow = sheet.getLastRow();
    if (lastRow > 1) {
      var idCol = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
      for (var vi = 0; vi < idCol.length; vi++) {
        existingIds[String(idCol[vi][0] || '').trim()] = true;
      }
    }
    var idTx;
    do { idTx = 'FR-' + Date.now(); } while (existingIds[idTx]);

    // Metode mengikuti gaya POS: CASH / QRIS
    var metodePos = metode.toUpperCase().indexOf('QR') !== -1 ? 'QRIS' : 'CASH';

    // Pastikan kolom Volume (ml) & HPP Satuan ada (migrasi idempotent)
    _ensurePenjualanHppColumns(ss);

    // Susunan kolom skema v2 (13 kolom):
    // ID Transaksi | Tanggal | Nama Produk | Volume (ml) | HPP Satuan | Jumlah |
    // Total Harga | Metode Pembayaran | Uang Dibayar | Uang Kembali | Modal |
    // Biaya Operasional | Laba bersih
    sheet.appendRow(_barisPenjualanV2({
      id: idTx, tanggal: tanggal, nama: namaProduk, volume: volume, hppSatuan: hpp,
      jumlah: jumlah, total: totalHarga, metode: metodePos, dibayar: totalHarga, kembali: 0
    }));

    // Simpan cabang transaksi (kolom Cabang paling kanan) supaya laporan bisa
    // difilter per cabang. Kolom dibuat otomatis bila belum ada.
    if (cabangSimpan) {
      try {
        var kolomCabang = _ensurePenjualanCabangColumn(ss);
        if (kolomCabang > 0) {
          sheet.getRange(sheet.getLastRow(), kolomCabang).setValue(cabangSimpan);
        }
      } catch (eCabang) {
        Logger.log('Simpan cabang warning: ' + eCabang);
      }
    }

    // Update stock
    try {
      updateStock(namaProduk, jumlah);
    } catch (stockErr) {
      Logger.log('Stock update warning: ' + stockErr);
    }

    return { status: 'success', message: 'Penjualan berhasil disimpan', idTx: idTx };
  });
}

// ============================================================
// ADAPTER SKEMA PENJUALAN (POS <-> DASHBOARD)
// ============================================================
// Aplikasi POS menulis baris Penjualan secara POSISIONAL mengikuti skema
// lama (sebelum kolom Volume (ml)/HPP Satuan disisipkan). Skema v2 dashboard
// punya 13 kolom, sedangkan tulisan POS cocok dengan tata letak lama:
//
//   v2:    ID | Tanggal | Nama | Volume(ml) | HPP Satuan | Jumlah | Total |
//          Metode | Dibayar | Kembali | Modal | Biaya Ops | Laba
//   POS:   ID | Tanggal | Nama | [qty]     | [subtotal] | (kosong)| [dibayar tx] |
//          [kembalian] | 0 | 0 | [subtotal] | (kosong) | (kosong)
//
// Adapter di sini menormalkan KEDUA arah penulisan ke satu bentuk kanonik
// sehingga reader laporan tidak perlu menafsir ulang saat runtime.

// Susun baris skema v2 dari field bernama — satu-satunya cara menulis baris
// Penjualan baru agar posisi kolom tidak pernah bergeser.
function _barisPenjualanV2(f) {
  var tanggal = f.tanggal instanceof Date ? f.tanggal : new Date(f.tanggal || Date.now());
  var jumlah = _num(f.jumlah);
  var total = _num(f.total);
  var hppSatuan = _num(f.hppSatuan);
  var laba = total - hppSatuan * jumlah;
  return [
    String(f.id || ''),
    tanggal,
    String(f.nama || ''),
    _num(f.volume) || 250,
    hppSatuan,
    jumlah,
    total,
    String(f.metode || '').toUpperCase(), // kosong = tidak tercatat (jangan mengarang CASH)
    _num(f.dibayar),
    _num(f.kembali),
    hppSatuan * jumlah, // Modal = HPP Satuan x Jumlah (biaya barang terjual)
    0,                  // Biaya Operasional diisi lewat sheet Credit/Debit
    laba
  ];
}

// Kembalikan true bila baris (array mentah) berpola tulisan POS: Jumlah
// kosong, qty di Volume, subtotal di HPP Satuan, Metode kosong/angka.
function _isBarisGayaPos(row, idx) {
  var metode = String(row[idx.idxMetode] || '').trim();
  var isNumericMetode = /^-?\d+([.,]\d+)?$/.test(metode);
  return _num(row[idx.idxVolume]) >= 1
    && _num(row[idx.idxHppSat]) > 0
    && _num(row[idx.idxJumlah]) <= 0
    && (metode === '' || isNumericMetode);
}

// Konversi satu baris gaya-POS -> skema v2. Return array 13 kolom atau null
// bila bukan baris POS/baris tidak lengkap (tidak diubah).
function _konversiBarisPosKeV2(row, masterHppMap) {
  var idx = {
    idxTx: 0, idxTgl: 1, idxProduk: 2, idxVolume: 3, idxHppSat: 4,
    idxJumlah: 5, idxTotal: 6, idxMetode: 7, idxDibayar: 8, idxKembali: 9, idxModal: 10
  };
  var nama = String(row[idx.idxProduk] || '').trim();
  var idTx = String(row[idx.idxTx] || '').trim();
  var tanggalCell = row[idx.idxTgl];
  if (!idTx || !nama || !tanggalCell) return null;
  if (!_isBarisGayaPos(row, idx)) return null;

  // Tanggal harus valid: objek Date dari sheet, atau teks yang bisa
  // di-parse (_parseSheetDateKey). Selain itu -> tolak (jangan diubah).
  var tgl = (tanggalCell instanceof Date && !isNaN(tanggalCell.getTime())) ? tanggalCell : null;
  if (!tgl) {
    var dateKey = _parseSheetDateKey(tanggalCell);
    if (!dateKey) return null;
    var pm = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    tgl = new Date(Number(pm[1]), Number(pm[2]) - 1, Number(pm[3]));
  }

  var jumlah = _num(row[idx.idxVolume]);
  var subtotal = _num(row[idx.idxHppSat]);
  // Kembalian POS ada di kolom Metode (angka); dibayar transaksi ada di Total Harga.
  var kembali = _num(String(row[idx.idxMetode] || '').replace(',', '.'));
  var dibayar = _num(row[idx.idxTotal]);
  var hppSatuan = _num(_hppDariMap(masterHppMap, nama))
    || getHppRate(nama, _extractVolumeFromName(nama) || 250);

  return _barisPenjualanV2({
    id: idTx,
    tanggal: tgl,
    nama: nama,
    volume: _extractVolumeFromName(nama) || 250,
    hppSatuan: hppSatuan,
    jumlah: jumlah,
    total: subtotal,
    metode: '', // JANGAN mengisi CASH/QRIS: POS tidak menulis metode, kosongkan agar terlihat jelas dan tidak menyesatkan laporan metode
    dibayar: dibayar > 0 ? dibayar : subtotal,
    kembali: kembali
  });
}

// Trigger onChange: berjalan otomatis setiap POS menulis/mengubah sheet
// (install sekali lewat pasangTriggerSinkronPos()). Idempotent — baris yang
// sudah v2 tidak disentuh.
function sinkronBarisPosOnChange(e) {
  try {
    if (!e || !e.changeType || String(e.changeType) !== 'EDIT') return;
    // e.source adalah Spreadsheet pemicu; duck-typing getSheetByName agar
    // kokoh lintas realm/runtime (instanceof Spreadsheet tidak reliable).
    var ss = (e.source && typeof e.source.getSheetByName === 'function')
      ? e.source
      : SpreadsheetApp.getActiveSpreadsheet();
    _konversiBarisPosDiSheet(ss);
  } catch (err) {
    Logger.log('ERROR sinkronBarisPosOnChange: ' + err);
  }
}

// Pindai sheet Penjualan dan tulis ulang baris gaya-POS ke skema v2.
// Return ringkasan; dipakai trigger dan migrasi manual.
function _konversiBarisPosDiSheet(ss) {
  var pj = _ensurePenjualanHppColumns(ss);
  var sheet = pj.sheet;
  if (!sheet) return { status: 'error', message: 'Sheet Penjualan tidak ditemukan' };
  var values = sheet.getDataRange().getValues();
  if (values.length <= 1) return { status: 'success', dikonversi: 0 };

  var masterHppMap = _readMasterHppMap(ss);
  var idx = { idxVolume: pj.idxVolume, idxHppSat: pj.idxHppSat, idxJumlah: _cariKolom(values[0], 'jumlah'), idxMetode: _cariKolom(values[0], 'metode') };
  if (idx.idxVolume === -1 || idx.idxHppSat === -1 || idx.idxJumlah === -1 || idx.idxMetode === -1) {
    return { status: 'error', message: 'Kolom v2 tidak lengkap di sheet Penjualan' };
  }

  var updated = 0;
  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    var converted = _konversiBarisPosKeV2(row, masterHppMap);
    if (!converted) continue;
    sheet.getRange(i + 1, 1, 1, converted.length).setValues([converted]);
    updated++;
    if (updated >= 200) break; // batas aman kuota per eksekusi
  }
  if (updated > 0) _invalidateProdukCache();
  return { status: 'success', dikonversi: updated };
}

// Cari index kolom berdasarkan substring header (lowercase).
function _cariKolom(headerRow, keyword) {
  for (var i = 0; i < headerRow.length; i++) {
    if (String(headerRow[i] || '').toLowerCase().indexOf(String(keyword).toLowerCase()) !== -1) return i;
  }
  return -1;
}

// Pasang trigger onChange (install SEKALI dari editor Apps Script).
function pasangTriggerSinkronPos() {
  // Hapus trigger lama dengan handler sama agar tidak dobel.
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sinkronBarisPosOnChange') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sinkronBarisPosOnChange').forSpreadsheet(getSpreadsheet()).onChange().create();
  return { status: 'success', message: 'Trigger sinkron POS terpasang' };
}

// Bootstrap otomatis saat dashboard dibuka (dipanggil doGet): bila trigger
// sinkron POS belum terpasang, pasang lalu migrasikan baris POS lama sekali
// jalan. Tidak pernah melempar error — kegagalan aktivasi tidak boleh
// mengganggu pemuatan dashboard.
function _bootstrapSinkronPos(ss) {
  try {
    var sudah = ScriptApp.getProjectTriggers().some(function (t) {
      return t.getHandlerFunction() === 'sinkronBarisPosOnChange';
    });
    if (!sudah) {
      ScriptApp.newTrigger('sinkronBarisPosOnChange').forSpreadsheet(ss).onChange().create();
      Logger.log('Bootstrap: trigger sinkronBarisPosOnChange terpasang');
    }
    // PERFORMA: doGet memanggil fungsi ini SETIAP kali dashboard dibuka, dan
    // reparasi + konversi membaca seluruh sheet Penjualan sebelum halaman login
    // sempat tampil. Cukup jalankan sekali per 6 jam; baris POS baru tetap
    // ditangani trigger onChange, dan tombol buka dashboard tidak lagi
    // menunggu migrasi yang biasanya tidak mengubah apa pun.
    var props = PropertiesService.getScriptProperties();
    var terakhir = Number(props.getProperty('BOOTSTRAP_POS_AT') || 0);
    if (terakhir && (Date.now() - terakhir) < 6 * 60 * 60 * 1000) return;
    props.setProperty('BOOTSTRAP_POS_AT', String(Date.now()));
    _reparasiMetodePosKosong(ss);
    var hasil = _konversiBarisPosDiSheet(ss);
    if (hasil && hasil.dikonversi > 0) Logger.log('Bootstrap: ' + hasil.dikonversi + ' baris POS dikonversi ke v2');
  } catch (e) {
    Logger.log('ERROR _bootstrapSinkronPos (diabaikan): ' + e);
  }
}

// REPARASI SEKALI JALAN: migrasi baris POS 27 Sep 2026 sebelumnya menulis
// 'CASH' ke kolom Metode, padahal POS tidak pernah mencatat metode — nilai
// asli CASH/QRIS tidak terekam di sheet sehingga tidak bisa dipulihkan.
// Kembalikan kolom H (Metode) baris tsb menjadi KOSONG, tanpa menyentuh
// kolom/data lain. Dijalankan maksimal satu kali (guard script property).
function _reparasiMetodePosKosong(ss) {
  var GUARD = 'REPARASI_METODE_POS_2709_DONE';
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty(GUARD)) return;
  try {
    var pj = _ensurePenjualanHppColumns(ss);
    var sheet = pj.sheet;
    if (!sheet) return;
    var values = sheet.getDataRange().getValues();
    var idxMet = _cariKolom(values[0], 'metode');
    if (idxMet === -1) return;
    var cleaned = 0;
    for (var i = 1; i < values.length; i++) {
      var rowKey = _parseSheetDateKey(values[i][1]);
      if (rowKey !== '2026-09-27') continue;
      if (String(values[i][idxMet] || '').trim().toUpperCase() !== 'CASH') continue;
      sheet.getRange(i + 1, idxMet + 1).setValue(''); // HANYA kolom Metode
      cleaned++;
    }
    props.setProperty(GUARD, 'cleaned=' + cleaned);
    Logger.log('Reparasi metode POS 27 Sep: ' + cleaned + ' baris dikosongkan');
  } catch (e) {
    Logger.log('ERROR _reparasiMetodePosKosong: ' + e);
  }
}

// ============================================================
// MIGRASI MANUAL (opsional): konversi seluruh baris POS lama ke v2.
// Jalankan dari editor Apps Script: migrasiBarisPosKeV2()
// Aman dijalankan berulang (idempotent).
function migrasiBarisPosKeV2() {
  var hasil = _konversiBarisPosDiSheet(getSpreadsheet());
  Logger.log('migrasiBarisPosKeV2: ' + JSON.stringify(hasil));
  return hasil;
}

function updateStock(namaProduk, qtySold) {
  var ss = getSpreadsheet();
  var sheet = ss.getSheetByName('Produk');
  if (!sheet || !namaProduk) return;
  var values = sheet.getDataRange().getValues();
  var header = [];
  for (var h = 0; h < values[0].length; h++) {
    header.push(String(values[0][h] || '').trim().toLowerCase());
  }

  var idxNama = header.indexOf('nama produk') !== -1 ? header.indexOf('nama produk') : header.indexOf('namaproduk');
  var idxStok = header.indexOf('stok') !== -1 ? header.indexOf('stok') : header.indexOf('stock');

  if (idxNama === -1 || idxStok === -1) return;

  for (var i = 1; i < values.length; i++) {
    var rowNama = String(values[i][idxNama] || '').trim();
    if (rowNama && namaProduk && rowNama.toLowerCase() === namaProduk.toString().toLowerCase()) {
      var currentStok = Number(values[i][idxStok] || 0);
      var newStok = currentStok - qtySold;
      if (newStok < 0) newStok = 0;
      sheet.getRange(i + 1, idxStok + 1).setValue(newStok);
      _invalidateProdukCache();
      break;
    }
  }
}

// ============================================================
// PRODUK CRUD
// ============================================================
// Cache daftar produk dengan TTL pendek: getProdukList bisa dipanggil
// beberapa kali per sesi (load awal + buka modal), dan setiap pemanggilan
// membaca ulang seluruh sheet dari Sheets API. TTL 30 detik menjaga data
// tetap "real" — perubahan stok dari POS/sheet maksimal basi 30 detik,
// dan tetap dibuang seketika setiap CRUD produk lewat dashboard.
var __produkCache = null;
var __produkCacheAt = 0;
var PRODUK_CACHE_TTL_MS = 30000;

function _invalidateProdukCache() {
  __produkCache = null;
  __produkCacheAt = 0;
}

// Simpan payload produk + nilai stok (satu objek) supaya cache tidak perlu
// dihitung dua kali.
function _cacheProduk(payload) {
  __produkCache = payload;
  __produkCacheAt = Date.now();
}

function getProdukList(token, cabangFilter) {
  return _guardToken(function () {
    var sess = _verifyToken(token, false);
    var filterCabang = _cabangEfektif(sess, cabangFilter);
    var kunciCacheCabang = String(filterCabang || '').toLowerCase();
    // Cache dipisah per cabang: angka cabang lain tidak boleh ikut tampil.
    if (__produkCache && __produkCache.cabang === kunciCacheCabang && (Date.now() - __produkCacheAt) < PRODUK_CACHE_TTL_MS) {
      var c = __produkCache;
      return {
        status: 'success', products: c.products, cached: true,
        nilaiStok: c.nilaiStok, totalUnit: c.totalUnit, rincian: c.rincian
      };
    }

    var ss = getSpreadsheet();
    var sheet = _ensureProdukDiscountColumns(_ensureProdukHppColumn(ss));
    if (!sheet) return { status: 'error', message: "Sheet Produk tidak ditemukan" };

    var values = sheet.getDataRange().getValues();
    if (!values || values.length <= 1) {
      _cacheProduk({ products: [], nilaiStok: 0, totalUnit: 0, rincian: [] });
      return { status: 'success', products: [], nilaiStok: 0, totalUnit: 0, rincian: [] };
    }

    var header = [];
    for (var h = 0; h < values[0].length; h++) {
      header.push(String(values[0][h] || '').trim());
    }

    var idxId = 0, idxNama = 1, idxStok = 2, idxHarga = 3, idxHpp = -1;
    var idxDiskonAktif = -1, idxTipeDiskon = -1, idxNilaiDiskon = -1;
    for (var hi = 0; hi < header.length; hi++) {
      var hLow = header[hi].toLowerCase();
      if (hLow === 'id produk' || hLow === 'idproduk' || hLow === 'id_produk' || hLow === 'id') idxId = hi;
      if (hLow === 'nama produk' || hLow === 'namaproduk' || hLow === 'nama_produk' || hLow === 'nama') idxNama = hi;
      if (hLow === 'stok' || hLow === 'stock' || hLow === 'qty' || hLow === 'jumlah') idxStok = hi;
      if (hLow === 'harga') idxHarga = hi;
      if (hLow === 'hpp') idxHpp = hi;
      if (hLow === 'diskon aktif') idxDiskonAktif = hi;
      if (hLow === 'tipe diskon') idxTipeDiskon = hi;
      if (hLow === 'nilai diskon') idxNilaiDiskon = hi;
    }

    // Filter cabang opsional (hanya bila sheet Produk punya kolom Cabang).
    var idxCabangProdukList = _idxKolomCabang(values[0]);
    var cabangListLower = kunciCacheCabang;
    var pakaiCabangList = cabangListLower !== '' && idxCabangProdukList !== -1;

    var products = [];
    for (var i = 1; i < values.length; i++) {
      var row = values[i];
      if (pakaiCabangList) {
        var cabangBarisProduk = String(row[idxCabangProdukList] || '').trim().toLowerCase();
        if (cabangBarisProduk !== cabangListLower) continue;
      }
      var idProduk = String(row[idxId] || '').trim();
      if (!idProduk) continue;

      products.push({
        idProduk: idProduk,
        namaProduk: String(row[idxNama] || '').trim(),
        stok: _num(row[idxStok]),
        hpp: idxHpp !== -1 ? _num(row[idxHpp]) : 0,
        harga: _num(row[idxHarga]),
        diskonAktif: idxDiskonAktif !== -1 && _diskonAktif(row[idxDiskonAktif]),
        tipeDiskon: idxTipeDiskon !== -1 ? String(row[idxTipeDiskon] || '').trim().toUpperCase() : '',
        nilaiDiskon: idxNilaiDiskon !== -1 ? _num(row[idxNilaiDiskon]) : 0
      });
    }

    // Nilai Stok ikut dihitung dari nilai yang SUDAH dibaca di atas (tanpa
    // pembacaan sheet tambahan) supaya tab Produk cukup satu panggilan server.
    // Nilai stok dihitung dari baris yang sudah tersaring cabang.
    var valuesNilai = values;
    if (pakaiCabangList) {
      valuesNilai = [values[0]];
      for (var vn = 1; vn < values.length; vn++) {
        if (String(values[vn][idxCabangProdukList] || '').trim().toLowerCase() === cabangListLower) valuesNilai.push(values[vn]);
      }
    }
    var nilai = _hitungNilaiStok(valuesNilai, idxNama, idxStok, idxHpp);
    var payload = {
      status: 'success',
      cabang: kunciCacheCabang,
      products: products,
      nilaiStok: nilai.nilaiStok,
      totalUnit: nilai.totalUnit,
      rincian: nilai.rincian
    };
    _cacheProduk(payload);
    return payload;
  });
}

function createProduk(token, payload) {
  return _guardToken(function () {
    _verifyToken(token, true);
    payload = payload || {};

    var idProduk = String(payload.idProduk || '').trim();
    var namaProduk = String(payload.namaProduk || '').trim();
    var stok = Number(payload.stok || 0);
    var harga = Number(payload.harga || 0);
    var hpp = Number(payload.hpp || 0);

    if (!idProduk) return { status: 'error', message: 'ID Produk wajib diisi' };
    if (!namaProduk) return { status: 'error', message: 'Nama Produk wajib diisi' };
    if (isNaN(stok) || stok < 0) return { status: 'error', message: 'Stok harus angka >= 0' };
    if (isNaN(harga) || harga < 0) return { status: 'error', message: 'Harga harus angka >= 0' };
    if (isNaN(hpp) || hpp < 0) return { status: 'error', message: 'HPP harus angka >= 0' };

    var ss = getSpreadsheet();
    var sheet = _ensureProdukDiscountColumns(_ensureProdukHppColumn(ss));
    if (!sheet) return { status: 'error', message: "Sheet Produk tidak ditemukan" };

    var values = sheet.getDataRange().getValues();
    var header = values.length ? values[0].map(function (h) { return String(h || '').trim(); }) : [];
    var idxId = _idxProdukHeader(header, ['ID Produk', 'id', 'id_produk'], 0);
    var idxNama = _idxProdukHeader(header, ['Nama Produk', 'nama'], 1);
    var idxStok = _idxProdukHeader(header, ['Stok', 'stock', 'qty'], 2);
    var idxHarga = _idxProdukHeader(header, ['Harga'], 3);
    var idxHpp = _idxProdukHeader(header, ['HPP'], -1);
    var idxDiskonAktif = _idxProdukHeader(header, ['Diskon Aktif'], -1);
    var idxTipeDiskon = _idxProdukHeader(header, ['Tipe Diskon'], -1);
    var idxNilaiDiskon = _idxProdukHeader(header, ['Nilai Diskon'], -1);
    for (var i = 1; i < values.length; i++) {
      var rowId = String(values[i][idxId] || '').trim();
      if (rowId && rowId === idProduk) {
        return { status: 'error', message: 'ID Produk sudah ada' };
      }
    }

    var diskonAktif = _diskonAktif(payload.diskonAktif);
    var tipeDiskon = String(payload.tipeDiskon || '').trim().toUpperCase();
    var nilaiDiskon = Number(payload.nilaiDiskon || 0);
    var pesanDiskon = _validasiDiskonProduk(diskonAktif, tipeDiskon, nilaiDiskon, harga);
    if (pesanDiskon) return { status: 'error', message: pesanDiskon };

    var newRow = new Array(header.length).fill('');
    newRow[idxId] = idProduk;
    newRow[idxNama] = namaProduk;
    newRow[idxStok] = stok;
    newRow[idxHarga] = harga;
    if (idxHpp !== -1) newRow[idxHpp] = hpp > 0 ? hpp : '';
    newRow[idxDiskonAktif] = diskonAktif;
    newRow[idxTipeDiskon] = tipeDiskon;
    newRow[idxNilaiDiskon] = isFinite(nilaiDiskon) ? nilaiDiskon : 0;
    sheet.appendRow(newRow);
    _invalidateProdukCache();
    return { status: 'success', message: 'Produk berhasil ditambahkan' };
  });
}

function updateProduk(token, idProduk, payload) {
  return _guardToken(function () {
    _verifyToken(token, true);
    payload = payload || {};

    var id = String(idProduk || '').trim();
    if (!id) return { status: 'error', message: 'ID Produk wajib diisi' };

    var namaProduk = payload.namaProduk !== undefined ? String(payload.namaProduk || '').trim() : null;
    var stok = payload.stok !== undefined ? Number(payload.stok || 0) : null;
    var harga = payload.harga !== undefined ? Number(payload.harga || 0) : null;
    var hpp = payload.hpp !== undefined ? Number(payload.hpp || 0) : null;

    if (namaProduk !== null && !namaProduk) return { status: 'error', message: 'Nama Produk wajib diisi' };
    if (stok !== null && (isNaN(stok) || stok < 0)) return { status: 'error', message: 'Stok harus angka >= 0' };
    if (harga !== null && (isNaN(harga) || harga < 0)) return { status: 'error', message: 'Harga harus angka >= 0' };
    if (hpp !== null && (isNaN(hpp) || hpp < 0)) return { status: 'error', message: 'HPP harus angka >= 0' };

    var ss = getSpreadsheet();
    var sheet = _ensureProdukDiscountColumns(ss.getSheetByName('Produk'));
    if (!sheet) return { status: 'error', message: "Sheet Produk tidak ditemukan" };

    var values = sheet.getDataRange().getValues();
    if (!values || values.length <= 1) {
      return { status: 'error', message: 'ID Produk tidak ditemukan' };
    }

    var header = [];
    for (var h = 0; h < values[0].length; h++) {
      header.push(String(values[0][h] || '').trim());
    }

    var idxId = _idxProdukHeader(header, ['ID Produk', 'id', 'id_produk'], 0);
    var idxNama = _idxProdukHeader(header, ['Nama Produk', 'nama'], 1);
    var idxStok = _idxProdukHeader(header, ['Stok', 'stock', 'qty'], 2);
    var idxHarga = _idxProdukHeader(header, ['Harga'], 3);
    var idxHpp = _idxProdukHeader(header, ['HPP'], -1);
    var idxDiskonAktif = _idxProdukHeader(header, ['Diskon Aktif'], -1);
    var idxTipeDiskon = _idxProdukHeader(header, ['Tipe Diskon'], -1);
    var idxNilaiDiskon = _idxProdukHeader(header, ['Nilai Diskon'], -1);
    for (var hi = 0; hi < header.length; hi++) {
      var hLow = header[hi].toLowerCase();
      if (hLow === 'jumlah') idxStok = hi;
    }

    for (var i = 1; i < values.length; i++) {
      var rowId = String(values[i][idxId] || '').trim();
      if (rowId === id) {
        var newIdInp = payload.idProduk ? String(payload.idProduk).trim() : '';
        var nextId = newIdInp !== '' ? newIdInp : id;
        var nextNama = namaProduk !== null ? namaProduk : String(values[i][idxNama] || '').trim();
        var nextStok = stok !== null ? stok : Number(values[i][idxStok] || 0);
        var nextHarga = harga !== null ? harga : Number(values[i][idxHarga] || 0);
        var nextHpp = hpp !== null ? hpp : (idxHpp !== -1 ? Number(values[i][idxHpp] || 0) : 0);
        var nextDiskonAktif = payload.diskonAktif !== undefined
          ? _diskonAktif(payload.diskonAktif)
          : _diskonAktif(values[i][idxDiskonAktif]);
        var nextTipeDiskon = payload.tipeDiskon !== undefined
          ? String(payload.tipeDiskon || '').trim().toUpperCase()
          : String(values[i][idxTipeDiskon] || '').trim().toUpperCase();
        var nextNilaiDiskon = payload.nilaiDiskon !== undefined
          ? Number(payload.nilaiDiskon || 0)
          : Number(values[i][idxNilaiDiskon] || 0);
        var pesanDiskon = _validasiDiskonProduk(nextDiskonAktif, nextTipeDiskon, nextNilaiDiskon, nextHarga);
        if (pesanDiskon) return { status: 'error', message: pesanDiskon };

        // Tulis semua kolom yang tersentuh dalam SATU setValues (round-trip minimal)
        var touched = [
          { idx: idxId, val: nextId },
          { idx: idxNama, val: nextNama },
          { idx: idxStok, val: nextStok },
          { idx: idxHarga, val: nextHarga }
        ];
        if (idxHpp !== -1) touched.push({ idx: idxHpp, val: nextHpp > 0 ? nextHpp : '' });
        if (payload.diskonAktif !== undefined) touched.push({ idx: idxDiskonAktif, val: nextDiskonAktif });
        if (payload.tipeDiskon !== undefined) touched.push({ idx: idxTipeDiskon, val: nextTipeDiskon });
        if (payload.nilaiDiskon !== undefined) touched.push({ idx: idxNilaiDiskon, val: isFinite(nextNilaiDiskon) ? nextNilaiDiskon : 0 });
        var colMin = Math.min.apply(null, touched.map(function (t) { return t.idx; }));
        var colMax = Math.max.apply(null, touched.map(function (t) { return t.idx; }));
        var rowVals = values[i].slice(colMin, colMax + 1);
        for (var t = 0; t < touched.length; t++) rowVals[touched[t].idx - colMin] = touched[t].val;
        sheet.getRange(i + 1, colMin + 1, 1, colMax - colMin + 1).setValues([rowVals]);

        _invalidateProdukCache();
        return { status: 'success', message: 'Produk berhasil diupdate' };
      }
    }

    return { status: 'error', message: 'ID Produk tidak ditemukan' };
  });
}

function deleteProduk(token, idProduk) {
  return _guardToken(function () {
    _verifyToken(token, true);

    var id = String(idProduk || '').trim();
    if (!id) return { status: 'error', message: 'ID Produk wajib diisi' };

    var ss = getSpreadsheet();
    var sheet = ss.getSheetByName('Produk');
    if (!sheet) return { status: 'error', message: "Sheet Produk tidak ditemukan" };

    var values = sheet.getDataRange().getValues();
    for (var i = 1; i < values.length; i++) {
      var rowId = String(values[i][0] || '').trim();
      if (rowId === id) {
        sheet.deleteRow(i + 1);
        _invalidateProdukCache();
        return { status: 'success', message: 'Produk berhasil dihapus' };
      }
    }

    return { status: 'error', message: 'ID Produk tidak ditemukan' };
  });
}

// ============================================================
// STOK BAHAN BAKU (Botol / Stiker / Sirop)
// Manajemen stok manual: penambahan (restock/belanja) dan pengurangan
// (koreksi rusak/hilang). Sengaja TIDAK terhubung ke transaksi kasir —
// penjualan hanya mengurangi stok Produk jadi, bukan bahan baku ini.
// ============================================================
var STOK_BAHAN_SHEET = 'Stok Bahan';
var STOK_BAHAN_LOG_SHEET = 'Riwayat Stok Bahan';
var BAHAN_DEFAULT_SATUAN = 'pcs';
// Bahan awal hanya di-seed saat sheet masih kosong; setelah itu daftar
// sepenuhnya dikelola lewat CRUD (tambah/ubah/hapus bahan).
var BAHAN_DEFAULTS = ['Botol', 'Stiker', 'Sirop'];

// Pastikan sheet stok & log ada dengan header yang benar. Aman dipanggil
// berulang; sheet yang sudah ada tidak disentuh. Layout lama (tanpa kolom
// Satuan) dimigrasikan sekali on-the-fly.
function _ensureStokBahanSheets(ss) {
  var stokSheet = ss.getSheetByName(STOK_BAHAN_SHEET);
  if (!stokSheet) {
    stokSheet = ss.insertSheet(STOK_BAHAN_SHEET);
    var seed = [['Bahan', 'Satuan', 'Sisa Stok', 'Diupdate']];
    for (var s = 0; s < BAHAN_DEFAULTS.length; s++) seed.push([BAHAN_DEFAULTS[s], BAHAN_DEFAULT_SATUAN, 0, '']);
    stokSheet.getRange(1, 1, seed.length, 4).setValues(seed);
    stokSheet.getRange(1, 1, 1, 4).setFontWeight('bold');
  } else {
    // Migrasi layout lama (Bahan | Sisa Stok | Diupdate) -> + kolom Satuan
    var head = stokSheet.getRange(1, 1, 1, Math.max(3, stokSheet.getLastColumn() || 3)).getValues()[0];
    if (String(head[0]).trim() === 'Bahan' && String(head[1]).trim() === 'Sisa Stok') {
      var old = stokSheet.getDataRange().getValues();
      var rows = [['Bahan', 'Satuan', 'Sisa Stok', 'Diupdate']];
      for (var r = 1; r < old.length; r++) {
        var nm = String(old[r][0] || '').trim();
        if (!nm) continue;
        rows.push([nm, BAHAN_DEFAULT_SATUAN, Number(old[r][1] || 0), String(old[r][2] || '')]);
      }
      if (rows.length === 1) {
        for (var d = 0; d < BAHAN_DEFAULTS.length; d++) rows.push([BAHAN_DEFAULTS[d], BAHAN_DEFAULT_SATUAN, 0, '']);
      }
      stokSheet.getRange(1, 1, rows.length, 4).setValues(rows);
    }
  }
  var logSheet = ss.getSheetByName(STOK_BAHAN_LOG_SHEET);
  if (!logSheet) {
    logSheet = ss.insertSheet(STOK_BAHAN_LOG_SHEET);
    logSheet.getRange(1, 1, 1, 6).setValues([['Timestamp', 'Jenis', 'Bahan', 'Perubahan', 'Sisa', 'Catatan']]);
    logSheet.getRange(1, 1, 1, 6).setFontWeight('bold');
  }
  return { stokSheet: stokSheet, logSheet: logSheet };
}

// Daftar bahan DINAMIS dari sheet -> { status, stok: [{bahan, satuan, sisa, diupdate}] }
function getStokBahan(token) {
  return _guardToken(function () {
    _verifyToken(token, false);
    var ss = getSpreadsheet();
    var sheets = _ensureStokBahanSheets(ss);
    var values = sheets.stokSheet.getDataRange().getValues();

    var stok = [];
    for (var i = 1; i < values.length; i++) {
      var nama = String(values[i][0] || '').trim();
      if (!nama) continue;
      stok.push({
        bahan: nama,
        satuan: String(values[i][1] || BAHAN_DEFAULT_SATUAN).trim() || BAHAN_DEFAULT_SATUAN,
        sisa: _num(values[i][2]),
        diupdate: String(values[i][3] || '')
      });
    }

    return { status: 'success', stok: stok };
  });
}

// Penyesuaian stok manual.
// token   : sesi login (hanya SUPER_ADMIN, konsisten dengan CRUD produk)
// bahan   : nama bahan apa pun yang terdaftar di sheet (dinamis)
// aksi    : 'tambah' (restock/belanja) | 'kurangi' (rusak/hilang/koreksi)
// jumlah  : angka > 0
// catatan : opsional, disimpan di riwayat untuk audit
function adjustStokBahan(token, bahan, aksi, jumlah, catatan) {
  return _guardToken(function () {
    var sess = _verifyToken(token, true);
    bahan = String(bahan || '').trim();
    aksi = String(aksi || '').trim().toLowerCase();
    catatan = String(catatan || '').trim().slice(0, 200);
    jumlah = Number(jumlah);

    if (aksi !== 'tambah' && aksi !== 'kurangi') return { status: 'error', message: 'Aksi harus tambah atau kurangi' };
    if (isNaN(jumlah) || jumlah <= 0) return { status: 'error', message: 'Jumlah harus angka lebih dari 0' };

    var ss = getSpreadsheet();
    var sheets = _ensureStokBahanSheets(ss);
    var values = sheets.stokSheet.getDataRange().getValues();

    var targetRow = -1, sisa = 0, satuan = BAHAN_DEFAULT_SATUAN, matchName = '';
    var daftar = [];
    for (var i = 1; i < values.length; i++) {
      var nm = String(values[i][0] || '').trim();
      if (!nm) continue;
      daftar.push(nm);
      if (nm.toLowerCase() === bahan.toLowerCase()) {
        targetRow = i + 1;
        matchName = nm;
        satuan = String(values[i][1] || BAHAN_DEFAULT_SATUAN).trim() || BAHAN_DEFAULT_SATUAN;
        sisa = _num(values[i][2]);
      }
    }
    if (targetRow === -1) {
      return { status: 'error', message: 'Bahan "' + bahan + '" tidak ditemukan. Pilih: ' + (daftar.join(', ') || '-') };
    }

    var delta = aksi === 'tambah' ? jumlah : -jumlah;
    var sisaBaru = sisa + delta;
    // Stok tidak pernah minus: pengurangan melebihi sisa ditolak
    if (sisaBaru < 0) {
      return { status: 'error', message: 'Pengurangan melebihi sisa stok (' + sisa + ' ' + satuan + '). Maksimal kurang ' + sisa + '.' };
    }

    var now = new Date();
    var stamp = Utilities.formatDate(now, 'Asia/Jakarta', 'yyyy-MM-dd HH:mm');
    sheets.stokSheet.getRange(targetRow, 1, 1, 4).setValues([[matchName, satuan, sisaBaru, stamp]]);

    // Riwayat untuk audit: kapan, apa, berapa, sisa akhir, catatan + user
    sheets.logSheet.appendRow([now, aksi === 'tambah' ? 'TAMBAH' : 'KURANGI', matchName, jumlah, sisaBaru, (catatan ? catatan + ' — ' : '') + String(sess.u || '')]);

    return {
      status: 'success',
      message: 'Stok ' + matchName + (aksi === 'tambah' ? ' berhasil ditambah ' : ' berhasil dikurangi ') + jumlah + ' ' + satuan + '. Sisa: ' + sisaBaru + ' ' + satuan + '.',
      bahan: matchName, satuan: satuan, aksi: aksi, jumlah: jumlah, sisa: sisaBaru
    };
  });
}

// ============================================================
// CRUD BAHAN (tambah / ubah / hapus daftar bahan baku)
// Semua hanya SUPER_ADMIN, konsisten dengan CRUD produk.
// ============================================================
function createBahanBaku(token, payload) {
  return _guardToken(function () {
    var sess = _verifyToken(token, true);
    payload = payload || {};
    var nama = String(payload.nama || '').trim();
    var satuan = String(payload.satuan || '').trim().toLowerCase() || BAHAN_DEFAULT_SATUAN;
    if (!nama) return { status: 'error', message: 'Nama bahan wajib diisi' };
    if (nama.length > 40) return { status: 'error', message: 'Nama bahan maksimal 40 karakter' };
    if (satuan.length > 12) return { status: 'error', message: 'Satuan maksimal 12 karakter' };

    var ss = getSpreadsheet();
    var sheets = _ensureStokBahanSheets(ss);
    var values = sheets.stokSheet.getDataRange().getValues();
    for (var i = 1; i < values.length; i++) {
      if (String(values[i][0] || '').trim().toLowerCase() === nama.toLowerCase()) {
        return { status: 'error', message: 'Bahan "' + nama + '" sudah terdaftar' };
      }
    }

    var now = new Date();
    sheets.stokSheet.appendRow([nama, satuan, 0, '']);
    sheets.logSheet.appendRow([now, 'BAHAN BARU', nama, 0, 0, 'Bahan ditambahkan ke daftar — ' + String(sess.u || '')]);
    return { status: 'success', message: 'Bahan "' + nama + '" berhasil ditambahkan. Atur sisa stoknya lewat tombol Tambah.', bahan: nama, satuan: satuan };
  });
}

function updateBahanBaku(token, namaLama, payload) {
  return _guardToken(function () {
    var sess = _verifyToken(token, true);
    payload = payload || {};
    namaLama = String(namaLama || '').trim();
    var namaBaru = String(payload.nama || '').trim();
    var satuan = String(payload.satuan || '').trim().toLowerCase() || BAHAN_DEFAULT_SATUAN;
    if (!namaLama) return { status: 'error', message: 'Nama bahan lama tidak boleh kosong' };
    if (!namaBaru) return { status: 'error', message: 'Nama bahan wajib diisi' };
    if (namaBaru.length > 40) return { status: 'error', message: 'Nama bahan maksimal 40 karakter' };
    if (satuan.length > 12) return { status: 'error', message: 'Satuan maksimal 12 karakter' };

    var ss = getSpreadsheet();
    var sheets = _ensureStokBahanSheets(ss);
    var values = sheets.stokSheet.getDataRange().getValues();

    var targetRow = -1, sisa = 0;
    for (var i = 1; i < values.length; i++) {
      var nm = String(values[i][0] || '').trim();
      if (!nm) continue;
      if (nm.toLowerCase() === namaLama.toLowerCase()) {
        targetRow = i + 1;
        sisa = _num(values[i][2]);
      } else if (nm.toLowerCase() === namaBaru.toLowerCase()) {
        return { status: 'error', message: 'Nama "' + namaBaru + '" sudah dipakai bahan lain' };
      }
    }
    if (targetRow === -1) return { status: 'error', message: 'Bahan "' + namaLama + '" tidak ditemukan' };

    // Rename/satuan BUKAN perubahan stok: sisa & kolom Diupdate dipertahankan
    sheets.stokSheet.getRange(targetRow, 1, 1, 2).setValues([[namaBaru, satuan]]);
    sheets.logSheet.appendRow([new Date(), 'UBAH BAHAN', namaBaru, 0, sisa, 'Diubah dari "' + namaLama + '" (satuan: ' + satuan + ') — ' + String(sess.u || '')]);
    return { status: 'success', message: 'Bahan "' + namaLama + '" berhasil diperbarui menjadi "' + namaBaru + '"', bahan: namaBaru, satuan: satuan };
  });
}

function deleteBahanBaku(token, nama) {
  return _guardToken(function () {
    var sess = _verifyToken(token, true);
    nama = String(nama || '').trim();
    if (!nama) return { status: 'error', message: 'Nama bahan wajib diisi' };

    var ss = getSpreadsheet();
    var sheets = _ensureStokBahanSheets(ss);
    var values = sheets.stokSheet.getDataRange().getValues();

    var targetRow = -1, sisa = 0, satuan = BAHAN_DEFAULT_SATUAN;
    for (var i = 1; i < values.length; i++) {
      if (String(values[i][0] || '').trim().toLowerCase() === nama.toLowerCase()) {
        targetRow = i + 1;
        satuan = String(values[i][1] || BAHAN_DEFAULT_SATUAN).trim() || BAHAN_DEFAULT_SATUAN;
        sisa = _num(values[i][2]);
        break;
      }
    }
    if (targetRow === -1) return { status: 'error', message: 'Bahan "' + nama + '" tidak ditemukan' };

    sheets.stokSheet.deleteRow(targetRow);
    sheets.logSheet.appendRow([new Date(), 'HAPUS BAHAN', nama, 0, sisa, 'Bahan dihapus dari daftar (sisa terakhir ' + sisa + ' ' + satuan + ') — ' + String(sess.u || '')]);
    return { status: 'success', message: 'Bahan "' + nama + '" berhasil dihapus. Riwayat penyesuaian tetap tersimpan.', bahan: nama };
  });
}

// Baris log terakhir (untuk baris "riwayat penyesuaian terakhir" di dashboard)
function getLastStokBahanLog(token) {
  return _guardToken(function () {
    _verifyToken(token, false);
    var ss = getSpreadsheet();
    var logSheet = ss.getSheetByName(STOK_BAHAN_LOG_SHEET);
    if (!logSheet) return { status: 'success', last: '' };
    var lastRow = logSheet.getLastRow();
    if (lastRow < 2) return { status: 'success', last: '' };
    var row = logSheet.getRange(lastRow, 1, 1, 6).getValues()[0];
    var stamp = row[0] instanceof Date
      ? Utilities.formatDate(row[0], 'Asia/Jakarta', 'dd MMM HH:mm')
      : String(row[0] || '');
    var last = (String(row[1] || '') + ' ' + String(row[3] || '') + ' ' + String(row[2] || '') +
      ' → sisa ' + String(row[4] || '') +
      (String(row[5] || '') ? ' — ' + String(row[5]) : '') +
      ' • ' + stamp);
    return { status: 'success', last: last };
  });
}

// ============================================================
// CREDIT/DEBIT
// ============================================================
function addCreditDebit(token, type, data) {
  return _guardToken(function () {
    _verifyToken(token, true);
    data = data || {};

    var ss = getSpreadsheet();
    var sheet = ss.getSheetByName('Credit/Debit');
    if (!sheet) {
      return { status: 'error', message: "Sheet CreditDebit tidak ditemukan" };
    }

    var tipeVal = String(type || data.tipe || '').trim().toUpperCase();
    if (tipeVal !== 'CREDIT' && tipeVal !== 'DEBIT') {
      return { status: 'error', message: "Type harus CREDIT atau DEBIT" };
    }
    var tanggal = data.tanggal ? new Date(data.tanggal + 'T00:00:00') : new Date();
    var kategori = String(data.kategori || '').trim();
    var deskripsi = String(data.deskripsi || '').trim();
    var metodePembayaran = String(data.metodePembayaran || data.paymentMethod || 'Cash').trim();
    var nominal = Number(data.nominal || 0);
    var jenisMentah = String(data.jenis === undefined || data.jenis === null ? '' : data.jenis).trim();

    if (!kategori) return { status: 'error', message: 'Kategori wajib diisi' };
    if (!deskripsi) return { status: 'error', message: 'Deskripsi wajib diisi' };
    if (isNaN(nominal) || nominal <= 0) return { status: 'error', message: 'Nominal harus angka > 0' };
    if (!jenisMentah) return { status: 'error', message: 'Jenis wajib diisi' };

    var jenisLabel = _labelJenisCd(tipeVal, jenisMentah);
    if (!jenisLabel) {
      return {
        status: 'error',
        message: 'Jenis "' + jenisMentah + '" tidak valid untuk tipe ' + tipeVal +
          '. Pilihan yang boleh: ' + CD_JENIS_VALID[tipeVal].join(', ') + '.'
      };
    }

    var paymentMethod = metodePembayaran.toUpperCase();
    if (paymentMethod === 'QRIS' || paymentMethod === 'QR' || paymentMethod === 'TRANSFER') {
      paymentMethod = 'QRIS';
    } else {
      paymentMethod = 'Cash';
    }

    // Tulis berdasar NAMA HEADER, bukan index kolom. Posisi kolom boleh
    // berubah di sheet, nilai tetap mendarat di kolom yang benar. Bila ada
    // kolom yang tidak ditemukan: balas error dan TIDAK menulis apa pun,
    // supaya baris setengah jadi (tanpa Jenis, atau Jenis di kolom salah)
    // tidak pernah terjadi.
    var headerRow = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0] || [];
    var peta = _petaKolomCd(headerRow);
    var kunci = ['tanggal', 'tipe', 'kategori', 'deskripsi', 'metode', 'nominal', 'jenis'];
    var namaKolom = {
      tanggal: 'Tanggal', tipe: 'Tipe', kategori: 'Kategori', deskripsi: 'Deskripsi',
      metode: 'Metode Pembayaran', nominal: 'Nominal', jenis: 'Jenis'
    };
    var hilang = [];
    var i;
    for (i = 0; i < kunci.length; i++) {
      if (peta[kunci[i]] < 0) hilang.push(namaKolom[kunci[i]]);
    }
    if (hilang.length) {
      return {
        status: 'error',
        message: 'Kolom ' + hilang.join(', ') + ' tidak ditemukan pada baris header ' +
          'sheet Credit/Debit. Catatan TIDAK disimpan supaya tidak ada data tertulis parsial.'
      };
    }

    var lebar = 0;
    for (i = 0; i < kunci.length; i++) {
      if (peta[kunci[i]] + 1 > lebar) lebar = peta[kunci[i]] + 1;
    }
    var baris = [];
    for (i = 0; i < lebar; i++) baris.push('');

    baris[peta.tanggal] = tanggal;
    baris[peta.tipe] = tipeVal;
    baris[peta.kategori] = kategori;
    baris[peta.deskripsi] = deskripsi;
    baris[peta.metode] = paymentMethod;
    baris[peta.nominal] = nominal;
    baris[peta.jenis] = jenisLabel; // label kanonik, bukan teks mentah user

    // SATU setValues = all-or-nothing.
    sheet.getRange(sheet.getLastRow() + 1, 1, 1, lebar).setValues([baris]);

    return { status: 'success', message: 'Catatan keuangan berhasil disimpan' };
  });
}

// ------------------------------------------------------------
// PETA KOLOM CREDIT/DEBIT - DICARI DARI NAMA HEADER, BUKAN INDEX
// ------------------------------------------------------------
// Bukti lapangan (2026-09-30, kueri per kolom huruf pada gviz):
//   PROD 17nWhZx... -> select A..G ada, select H..J = "NO_COLUMN".
//                     Kolom G berheader "Jenis" (Bahan Baku / Kemasan /
//                     Biaya Operasional).
//   DEV  1CVrF7B3... -> hanya A..F. TIDAK ADA kolom "Jenis" sama sekali.
//
// Karena itu index kolom TIDAK boleh dikunci. Kalau dikunci ke 6, di DEV
// setiap baris akan terbaca "jenis kosong" -> semua baris jadi tidak
// dikenal -> Biaya = 0 -> Laba Bersih overstate sebesar SELURUH total
// CREDIT tanpa satu pun error yang terlihat. Peta kolom dibaca dari baris
// header tiap kali.
var CD_JENIS_HEADERS = ['jenis', 'jenis biaya', 'jenis transaksi', 'kategori jenis'];
var CD_TANGGAL_HEADERS = ['tanggal', 'tgl', 'date'];
var CD_TIPE_HEADERS = ['tipe', 'type'];
var CD_NOMINAL_HEADERS = ['nominal', 'jumlah', 'nilai'];

// ============================================================
// DAFTAR JENIS YANG VALID - SUMBER TUNGGAL
// ============================================================
// Konstanta SATU INI dipakai bersama tiga tempat supaya tidak bisa berbeda:
//   1. validasi server di addCreditDebit,
//   2. form dashboard lewat getCreditDebitJenisOptions (HTML dilarang
//      menyalin daftar ini menjadi <option> hard-coded),
//   3. pemasangan dropdown validasi data di kolom Jenis sheet (fungsi
//      pasangValidasiJenisCd di bawah, dijalankan sekali dari editor).
// Menambah label di sini otomatis membuka pilihan di form, di validasi
// server, dan di dropdown sheet yang dipasang ulang.
//
// CATATAN: daftar ini hanya untuk input BARU. Label lama yang tidak ada di
// sini ("Campuran", "Pengembalian uang modal", "operasional") TETAP
// dikenali _peranBarisCd untuk baris yang sudah ada di sheet.
var CD_JENIS_VALID = {
  CREDIT: ['Bahan Baku', 'Kemasan', 'Biaya Operasional', 'Gaji Karyawan', 'Non Operasional', 'Uang Modal', 'Prive'],
  DEBIT: ['Pendapatan Lain']
};

// Daftar untuk dropdown kolom Jenis di sheet. Label lama ("Campuran",
// "Pengembalian uang modal") ikut ditampilkan supaya baris lama tetap bisa
// dipilih ulang tanpa diketik manual. Input BARU tetap dibatasi
// CD_JENIS_VALID oleh addCreditDebit.
function _opsiDropdownJenisCd() {
  var opsi = CD_JENIS_VALID.CREDIT.concat(CD_JENIS_VALID.DEBIT);
  var lama = ['Campuran', 'Pengembalian uang modal'];
  for (var i = 0; i < lama.length; i++) {
    if (opsi.indexOf(lama[i]) < 0) opsi.push(lama[i]);
  }
  return opsi;
}

// Pasang dropdown Jenis pada kolom Jenis sheet Credit/Debit supaya nilai
// yang diketik langsung di spreadsheet sama dengan daftar di Code.gs.
// Jalankan SEKALI dari editor Apps Script (pilih fungsi ini, klik Run).
// Baris lama yang nilainya di luar daftar TIDAK ditolak (allowInvalid) -
// validasi hanya menolong pengetikan, bukan menghapus data lama.
function pasangValidasiJenisCd() {
  var ss = getSpreadsheet();
  var sheet = ss.getSheetByName('Credit/Debit');
  if (!sheet) return { status: 'error', message: 'Sheet Credit/Debit tidak ditemukan' };
  var headerRow = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0] || [];
  var idx = _petaKolomCd(headerRow).jenis;
  if (idx < 0) {
    return { status: 'error', message: 'Kolom Jenis tidak ditemukan pada baris header sheet Credit/Debit' };
  }
  var barisAwal = 2;
  var barisAkhir = Math.max(sheet.getMaxRows(), sheet.getLastRow() + 200);
  var aturan = SpreadsheetApp.newDataValidation()
    .requireValueInList(_opsiDropdownJenisCd(), true)
    .setAllowInvalid(true)
    .setHelpText('Pilih Jenis. Input baru: ' + CD_JENIS_VALID.CREDIT.join(' / ') +
      ' (Credit) atau ' + CD_JENIS_VALID.DEBIT.join(' / ') + ' (Debit).')
    .build();
  sheet.getRange(barisAwal, idx + 1, barisAkhir - barisAwal + 1, 1).setDataValidation(aturan);
  return { status: 'success', message: 'Dropdown Jenis terpasang di kolom ' + (idx + 1) };
}

// Baca aturan validasi yang SUDAH terpasang di satu sel kolom Jenis.
// Dipakai untuk memutuskan perlu menulis ulang atau tidak, dan untuk
// membuktikan isi sheet sesudah pemasangan.
function _bacaValidasiJenisCd(sheet, idx, baris) {
  var dv = sheet.getRange(baris, idx + 1, 1, 1).getDataValidations()[0][0];
  if (!dv) return null;
  var vals = dv.getCriteriaValues ? dv.getCriteriaValues() : [];
  // Apps Script membungkus daftar dalam satu array lagi: [['a','b']].
  var daftar = (vals && vals.length && Array.isArray(vals[0])) ? vals[0] : (vals || []);
  return {
    daftar: daftar,
    allowInvalid: dv.getAllowInvalid ? !!dv.getAllowInvalid() : null,
    help: dv.getHelpText ? String(dv.getHelpText() || '') : ''
  };
}

// Samakan dropdown kolom Jenis di sheet dengan CD_JENIS_VALID. Aman
// dijalankan berkali-kali: menulis HANYA kalau daftarnya berbeda, jadi
// pemanggilan rutin tidak mengubah apa pun.
// Kolom yang berada di dalam Tabel Google Sheets tidak bisa diubah lewat
// Apps Script; bagian itu dilaporkan (kolomDiTabel) dan sisanya tetap jalan.
// Dipanggil otomatis dari getCreditDebitJenisOptions (form dashboard),
// sehingga penambahan label baru tidak butuh langkah manual di editor.
function _sinkronValidasiJenisCd(ss) {
  ss = ss || getSpreadsheet();
  var sheet = ss.getSheetByName('Credit/Debit');
  if (!sheet) return { status: 'error', message: 'Sheet Credit/Debit tidak ditemukan' };
  var headerRow = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0] || [];
  var idx = _petaKolomCd(headerRow).jenis;
  if (idx < 0) {
    return { status: 'error', message: 'Kolom Jenis tidak ditemukan pada baris header sheet Credit/Debit' };
  }
  var diinginkan = _opsiDropdownJenisCd();
  var kolomDiTabel = false;
  var sudah = null;
  // Baris data bisa berada di dalam "Tabel" Google Sheets. Kolom bertipe
  // tabel menolak dibaca/diubah lewat Apps Script (batasan Google, bukan bug
  // kode ini). Kegagalan membaca di sini TIDAK boleh menggagalkan
  // penyelarasan untuk baris lain di bawah tabel.
  try {
    sudah = _bacaValidasiJenisCd(sheet, idx, 2);
  } catch (eBacaData) {
    kolomDiTabel = true;
    sudah = null;
  }
  var sama = !!sudah && String(sudah.daftar.join('|')) === String(diinginkan.join('|'));
  var hasilPasang = null;
  // Saat kolom ada di dalam Tabel, penulisan lewat SpreadsheetApp ditolak
  // Google; jalurnya Sheets API di bawah. Jangan dicoba supaya tidak error.
  if (!sama && !kolomDiTabel) {
    try { hasilPasang = pasangValidasiJenisCd(); }
    catch (ePasang) { hasilPasang = { status: 'error', message: String(ePasang && ePasang.message ? ePasang.message : ePasang) }; }
  }

  // Bukti dibaca dari baris kosong pertama sesudah data: baris itu di luar
  // Tabel, jadi selalu bisa diperiksa.
  var barisBukti = 2;
  try { barisBukti = Math.max(2, sheet.getLastRow() + 1); } catch (eBaris) { barisBukti = 2; }
  var sesudah = null;
  try { sesudah = _bacaValidasiJenisCd(sheet, idx, barisBukti); } catch (eBukti) { sesudah = null; }
  var cocok = !!sesudah && String(sesudah.daftar.join('|')) === String(diinginkan.join('|'));

  // Kalau aturan di sel tidak bisa dibaca / belum cocok, coba jalur Sheets
  // API. Ini juga satu-satunya jalan untuk kolom di dalam Tabel (kolomDiTabel).
  var hasilTabel = null;
  if (!cocok) {
    try { hasilTabel = pasangDropdownTabelJenis(); }
    catch (eTabel) { hasilTabel = { status: 'error', message: String(eTabel && eTabel.message ? eTabel.message : eTabel) }; }
    if (hasilTabel && hasilTabel.status === 'success') cocok = true;
  }

  return {
    status: cocok ? 'success' : 'error',
    tabel: hasilTabel,
    diperbarui: !sama,
    pesanPasang: hasilPasang ? hasilPasang.message : 'sudah sama, tidak ditulis ulang',
    sheet: 'Credit/Debit',
    kolomJenis: idx + 1,
    barisMulai: 2,
    barisBukti: barisBukti,
    kolomDiTabel: kolomDiTabel,
    daftarDiinginkan: diinginkan,
    daftarDiSheet: sesudah ? sesudah.daftar : null,
    allowInvalidDiSheet: sesudah ? sesudah.allowInvalid : null,
    helpDiSheet: sesudah ? sesudah.help : ''
  };
}

// Baca definisi Tabel Google Sheets di sheet Credit/Debit lewat Sheets API.
// SpreadsheetApp tidak bisa melihat/mengubah kolom bertipe tabel.
function _bacaTabelCreditDebitCd() {
  var hasil = Sheets.Spreadsheets.get(getActiveSheetId(), {
    fields: 'sheets(properties(sheetId,title),tables)'
  });
  var sheets = (hasil && hasil.sheets) || [];
  for (var i = 0; i < sheets.length; i++) {
    if (sheets[i].properties && sheets[i].properties.title === 'Credit/Debit') {
      return (sheets[i].tables || [])[0] || null;
    }
  }
  return null;
}

// Nilai dropdown milik kolom Jenis DI DALAM Tabel Google Sheets.
function _daftarAturanTabelCd(prop) {
  var c = prop && prop.dataValidationRule && prop.dataValidationRule.condition;
  var nilai = (c && c.values) || [];
  var hasil = [];
  for (var i = 0; i < nilai.length; i++) hasil.push(String(nilai[i].userEnteredValue || ''));
  return hasil;
}

// Pasang dropdown Jenis pada kolom Tabel lewat Sheets API. SpreadsheetApp
// DITOLAK Google untuk kolom bertipe tabel ("cells in typed columns"), jadi
// ini satu-satunya jalan resmi. Aman diulang: hanya menulis bila daftar
// berbeda, dan hasilnya dibaca ULANG dari server sebagai bukti.
function pasangDropdownTabelJenis() {
  var ss = getSpreadsheet();
  var sheet = ss.getSheetByName('Credit/Debit');
  if (!sheet) return { status: 'error', message: 'Sheet Credit/Debit tidak ditemukan' };
  var headerRow = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0] || [];
  var idx = _petaKolomCd(headerRow).jenis;
  if (idx < 0) return { status: 'error', message: 'Kolom Jenis tidak ditemukan pada baris header' };

  var tabel = _bacaTabelCreditDebitCd();
  if (!tabel || !tabel.tableId) {
    return { status: 'error', message: 'Sheet Credit/Debit tidak memakai Tabel Google Sheets' };
  }
  var mulaiKolom = (tabel.range && tabel.range.startColumnIndex) || 0;
  var kolomRelatif = idx - mulaiKolom;

  // Nilai lama ikut masuk daftar supaya chip yang sudah ada tidak dianggap
  // tidak sah dan tidak ada data yang tampak rusak.
  var daftar = _opsiDropdownJenisCd().slice();
  var barisData = Math.max(0, sheet.getLastRow() - 1);
  if (barisData > 0) {
    var nilai = sheet.getRange(2, idx + 1, barisData, 1).getValues();
    for (var r = 0; r < nilai.length; r++) {
      var v = String(nilai[r][0] || '').trim();
      if (v && daftar.indexOf(v) < 0) daftar.push(v);
    }
  }

  var props = (tabel.columnProperties || []).slice();
  var target = null;
  for (var c = 0; c < props.length; c++) {
    if (props[c].columnIndex === kolomRelatif) { target = props[c]; break; }
  }
  if (!target) return { status: 'error', message: 'Kolom Jenis tidak ada di dalam Tabel' };

  var aturanLama = _daftarAturanTabelCd(target);
  var perluUpdate = String(aturanLama.join('|')) !== String(daftar.join('|'));

  if (perluUpdate) {
    target.columnType = 'DROPDOWN';
    target.dataValidationRule = {
      condition: {
        type: 'ONE_OF_LIST',
        values: daftar.map(function (x) { return { userEnteredValue: x }; })
      }
    };
    Sheets.Spreadsheets.batchUpdate({
      requests: [{
        updateTable: {
          table: { tableId: tabel.tableId, columnProperties: props },
          fields: 'columnProperties'
        }
      }]
    }, getActiveSheetId());
  }

  // BUKTI: baca ulang dari server, bukan dari variabel lokal. Saat tidak ada
  // perubahan, hasil pembacaan pertama sudah cukup (tidak perlu GET kedua).
  var targetBaru = target;
  if (perluUpdate) {
    var tabelBaru = _bacaTabelCreditDebitCd();
    var propsBaru = (tabelBaru && tabelBaru.columnProperties) || [];
    targetBaru = null;
    for (var k = 0; k < propsBaru.length; k++) {
      if (propsBaru[k].columnIndex === kolomRelatif) { targetBaru = propsBaru[k]; break; }
    }
  }
  var aturanBaru = _daftarAturanTabelCd(targetBaru);
  var cocok = String(aturanBaru.join('|')) === String(daftar.join('|'));
  return {
    status: cocok ? 'success' : 'error',
    diperbarui: perluUpdate,
    tabelId: tabel.tableId,
    kolomJenis: idx + 1,
    tipeKolom: targetBaru ? String(targetBaru.columnType || '') : '',
    daftarDiTabel: aturanBaru,
    daftarDiinginkan: daftar
  };
}

// Kembalikan label KANONIK bila jenis valid untuk tipe itu, atau '' bila
// tidak. Pencocokan PERSIS setelah trim: label yang sampai ke sheet selalu
// identik dengan daftar validasi, tanpa perubahan huruf besar/kecil atau
// tanda hubung di tengah jalan.
function _labelJenisCd(tipe, jenis) {
  var t = String(tipe === undefined || tipe === null ? '' : tipe).trim().toUpperCase();
  if (t !== 'CREDIT' && t !== 'DEBIT') return '';
  var j = String(jenis === undefined || jenis === null ? '' : jenis).trim();
  if (!j) return '';
  var daftar = CD_JENIS_VALID[t];
  var i = daftar.indexOf(j);
  return i < 0 ? '' : daftar[i];
}

// Daftar Jenis untuk form dashboard. Bukan data usaha, jadi cukup login
// biasa (bukan SUPER_ADMIN).
function getCreditDebitJenisOptions(token) {
  return _guardToken(function () {
    _verifyToken(token, false);
    // Setiap form Catatan Keuangan dibuka, dropdown kolom Jenis di sheet
    // ikut diselaraskan. Gagal di sini TIDAK boleh menggagalkan form.
    try { _sinkronValidasiJenisCd(getSpreadsheet()); }
    catch (e) { Logger.log('Sinkron validasi Jenis dilewati: ' + e); }
    return {
      status: 'success',
      data: {
        CREDIT: CD_JENIS_VALID.CREDIT.slice(),
        DEBIT: CD_JENIS_VALID.DEBIT.slice()
      }
    };
  });
}

// Cocokkan nama header. Tahap 1: persis. Tahap 2: substring (mis. header
// "Metode Pembayaran" vs pilihan "metode"). Kembalikan -1 bila tidak ada.
function _cariKolomCd(headerRow, pilihan) {
  var row = headerRow || [];
  var h, k, label;
  for (h = 0; h < row.length; h++) {
    label = String(row[h] === undefined || row[h] === null ? '' : row[h]).trim().toLowerCase();
    if (!label) continue;
    for (k = 0; k < pilihan.length; k++) {
      if (label === pilihan[k]) return h;
    }
  }
  for (h = 0; h < row.length; h++) {
    label = String(row[h] === undefined || row[h] === null ? '' : row[h]).trim().toLowerCase();
    if (!label) continue;
    for (k = 0; k < pilihan.length; k++) {
      if (label.indexOf(pilihan[k]) >= 0) return h;
    }
  }
  return -1;
}

function _petaKolomCd(headerRow) {
  return {
    tanggal: _cariKolomCd(headerRow, CD_TANGGAL_HEADERS),
    tipe: _cariKolomCd(headerRow, CD_TIPE_HEADERS),
    kategori: _cariKolomCd(headerRow, ['kategori']),
    deskripsi: _cariKolomCd(headerRow, ['deskripsi', 'keterangan', 'catatan']),
    metode: _cariKolomCd(headerRow, ['metode pembayaran', 'metode', 'pembayaran']),
    nominal: _cariKolomCd(headerRow, CD_NOMINAL_HEADERS),
    jenis: _cariKolomCd(headerRow, CD_JENIS_HEADERS)
  };
}

// Ambil satu sel: pakai kolom hasil deteksi; kalau tidak ada, pakai posisi
// lama sebagai jaring pengaman (hanya untuk kolom lama yang selalu ada).
function _selCd(row, idx, fallbackIdx) {
  if (idx >= 0) return row[idx];
  if (fallbackIdx >= 0) return row[fallbackIdx];
  return '';
}

function _readCreditDebitItems(ss, startDate, endDate, cabangFilter) {
  var sheet = ss.getSheetByName('Credit/Debit');
  if (!sheet) return [];

  var values = sheet.getDataRange().getValues();
  if (!values || !values.length) return [];

  var startKey = _normDateKey(startDate);
  var endKey = _normDateKey(endDate);
  var peta = _petaKolomCd(values[0]);
  // Filter cabang opsional: hanya diterapkan bila sheet punya kolom Cabang.
  var idxCabangCd = _idxKolomCabang(values[0]);
  var cabangCd = String(cabangFilter || '').trim().toLowerCase();
  var pakaiCabangCd = cabangCd !== '' && idxCabangCd !== -1;
  var items = [];

  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    if (pakaiCabangCd) {
      var cabangBarisCd = String(row[idxCabangCd] || '').trim().toLowerCase();
      if (cabangBarisCd !== cabangCd) continue;
    }
    var rowKey = _parseSheetDateKey(_selCd(row, peta.tanggal, 0));
    if (!rowKey) continue;

    if (startKey && rowKey < startKey) continue;
    if (endKey && rowKey > endKey) continue;

    items.push({
      tanggal: rowKey,
      tipe: String(_selCd(row, peta.tipe, 1) || ''),
      kategori: String(_selCd(row, peta.kategori, 2) || ''),
      deskripsi: String(_selCd(row, peta.deskripsi, 3) || ''),
      metodePembayaran: String(_selCd(row, peta.metode, 4) || ''),
      nominal: _num(_selCd(row, peta.nominal, 5)),
      jenis: String(_selCd(row, peta.jenis, 6) || ''),
      // PENTING: bila sheet tidak punya kolom Jenis, ini harus TERLIHAT di
      // dashboard sebagai peringatan, bukan Resultan diam-diam nol.
      jenisTerdeteksi: peta.jenis !== -1
    });
  }

  return items;
}

// ============================================================
// KPI CREDIT/DEBIT - NORMALISASI, KLASIFIKASI, AGREGASI
// ============================================================
//
// RUMUS KPI (keputusan pemilik usaha, 2026-09-30)
//   Penjualan Bersih   = Gross Sales        (tidak ada diskon/refund di sistem)
//   HPP                = SUM(HPP satuan x qty terjual)   (dari Penjualan)
//   Laba Kotor         = Penjualan Bersih - HPP
//   Pendapatan Lain    = Tipe DEBIT  dengan Jenis PENDAPATAN_LAIN
//   Biaya Operasional  = Tipe CREDIT dengan Jenis BIAYA_OPERASIONAL
//   Beban Non-Oper.    = Tipe CREDIT dengan Jenis NON_OPERASIONAL
//   Laba Bersih        = Penjualan Bersih - HPP
//                        + Pendapatan Lain - Biaya Operasional - Beban Non-Operasional
//
// EMPAT BUCKET YANG SENGAJA TIDAK MASUK RUMUS:
//   BAHAN_BAKU / KEMASAN -> INVENTORI. Sudah tercakup di HPP produk terjual
//     (sudah dikonfirmasi pemilik usaha). Kalau ikut dikurangi lagi, laba
//     dobel hapus sebesar total pembelian bahan baku + kemasan periode itu.
//   CAMPURAN             -> belum bisa dipecah per item, nominal tidak
//     terbagi. Tidak boleh diasumsikan masuk kategori manapun.
//   PENDANAAN_MODAL      -> CREDIT berlabel "Uang Modal" / "Pengembalian uang
//     modal" (keputusan pemilik 2026-10-02): dana kembali ke pemilik
//     (drawings), bukan beban usaha. Dilaporkan terpisah di dashboard.
//   GAJI_KARYAWAN        -> BUKAN bucket terpisah. Gaji adalah beban usaha,
//     jadi sengaja masuk BIAYA_OPERASIONAL dan mengurangi Laba Bersih.
//     Nominalnya dijumlah terpisah di gajiKaryawan untuk catatan penggajian.
//   TIDAK_DIKENAL        -> Jenis kosong / nilai lama ("operasional") yang
//     tidak punyapadanan di skema baru. Dilaporkan eksplisit ke dashboard.
//
// Normalisasi nilai Jenis: tahan huruf besar/kecil, spasi berlebih, dan
// tanda hubung. "Bahan baku" / "BAHAN_BAKU" / "Bahan  Baku" -> "BAHAN_BAKU".
// Penting: spasi diubah jadi underscore, BUKAN dihapus. Menghapus spasi
// menghasilkan "BIAYAOPERASIONAL" yang tidak sama sekali dengan
// "BIAYA_OPERASIONAL" sehingga tidak ada baris yang cocok.
function _normJenisCd(v) {
  if (v === undefined || v === null) return '';
  return String(v).trim().toUpperCase().replace(/[\s\-]+/g, '_');
}

// Peran satu baris Credit/Debit terhadap Laba Bersih.
// Tipe dicek lebih dulu supaya pasangan yang tidak logis (mis. DEBIT +
// "Bahan Baku") jatuh ke TIDAK_DIKENAL, bukan tersedot ke bucket lain.
function _peranBarisCd(jenis, tipe) {
  var j = _normJenisCd(jenis);
  var t = String(tipe === undefined || tipe === null ? '' : tipe).trim().toUpperCase();

  if (t === 'CREDIT' && j === 'BIAYA_OPERASIONAL') return 'BIAYA_OPERASIONAL';
  // Gaji karyawan = beban usaha nyata, jadi ikut mengurangi Laba Bersih
  // lewat bucket Biaya Operasional. Nominalnya dijumlah terpisah
  // (gajiKaryawan) supaya penggajian tetap terlihat di dashboard.
  if (t === 'CREDIT' && j === 'GAJI_KARYAWAN') return 'BIAYA_OPERASIONAL';
  if (t === 'CREDIT' && j === 'NON_OPERASIONAL') return 'NON_OPERASIONAL';
  if (t === 'DEBIT' && j === 'PENDAPATAN_LAIN') return 'PENDAPATAN_LAIN';
  if (t === 'CREDIT' && (j === 'BAHAN_BAKU' || j === 'KEMASAN')) return 'INVENTORI';
  // Uang Modal / Pengembalian uang modal = dana kembali ke pemilik
  // (drawings), bukan beban usaha. Lengkapnya lihat komentar RUMUS KPI.
  // Prive = ambilan pemilik, sifatnya sama dengan Uang Modal: dana pemilik,
  // bukan biaya usaha, jadi tidak mengurangi Laba Bersih.
  if (t === 'CREDIT' && (j === 'UANG_MODAL' || j === 'PENGEMBALIAN_UANG_MODAL' || j === 'PENGEMBALIAN_MODAL' || j === 'PRIVE')) return 'PENDANAAN_MODAL';
  if (t === 'CREDIT' && j === 'CAMPURAN') return 'CAMPURAN';
  return 'TIDAK_DIKENAL';
}

function _alasanBarisCd(jenis, tipe) {
  var j = _normJenisCd(jenis);
  var t = String(tipe === undefined || tipe === null ? '' : tipe).trim().toUpperCase();
  if (j === '') return 'JENIS_KOSONG';
  if (j === 'CAMPURAN') return 'CAMPURAN';
  return 'JENIS_TIDAK_DIKENAL';
}

// Tanggal item sudah berupa key "YYYY-MM-DD" dari _readCreditDebitItems.
// Guard ini hanya untuk data yang datang dari sumber lain.
function _tanggalKeyCd(v) {
  if (v === undefined || v === null || v === '') return '';
  if (v instanceof Date) {
    var m = v.getMonth() + 1, d = v.getDate();
    return v.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (d < 10 ? '0' : '') + d;
  }
  return String(v);
}

// Agregasi Credit/Debit untuk periode terpilih DAN periode pembanding.
// Dua periode dihitung dari satu kali baca sheet lalu dipartisi per baris,
// sehingga badge delta tidak butuh round-trip tambahan.
function _agregasiKpiCd(cdItems, startKey, endKey, prevStartKey, prevEndKey) {
  var a = {
    biayaOperasional: 0,
    bebanNonOperasional: 0,
    pendapatanLain: 0,
    inventori: 0,
    pendanaanModal: 0,
    gajiKaryawan: 0,
    campuran: 0,
    tidakDikenali: 0,
    tidakDikenaliDetail: [],
    kolomJenisHilang: false,
    prevBiayaOperasional: 0,
    prevBebanNonOperasional: 0,
    prevPendapatanLain: 0
  };
  if (!Array.isArray(cdItems)) return a;

  for (var i = 0; i < cdItems.length; i++) {
    var it = cdItems[i];
    if (!it) continue;
    if (it.jenisTerdeteksi === false) a.kolomJenisHilang = true;

    var tgl = _tanggalKeyCd(it.tanggal);
    if (!tgl) continue;

    var inCur = (!startKey || tgl >= String(startKey)) && (!endKey || tgl <= String(endKey));
    var inPrev = !!prevStartKey && tgl >= String(prevStartKey) && tgl <= String(prevEndKey);

    var peran = _peranBarisCd(it.jenis, it.tipe);
    var v = _num(it.nominal);

    if (peran === 'BIAYA_OPERASIONAL') {
      if (inCur) a.biayaOperasional += v;
      if (inCur && _normJenisCd(it.jenis) === 'GAJI_KARYAWAN') a.gajiKaryawan += v;
      if (inPrev) a.prevBiayaOperasional += v;
    } else if (peran === 'NON_OPERASIONAL') {
      if (inCur) a.bebanNonOperasional += v;
      if (inPrev) a.prevBebanNonOperasional += v;
    } else if (peran === 'PENDAPATAN_LAIN') {
      if (inCur) a.pendapatanLain += v;
      if (inPrev) a.prevPendapatanLain += v;
    } else if (peran === 'INVENTORI') {
      // HAPUS dari rumus. Disimpan hanya untuk laporan/audit.
      if (inCur) a.inventori += v;
    } else if (peran === 'PENDANAAN_MODAL') {
      // Pendanaan pemilik bukan beban - disimpan hanya untuk rekonsiliasi.
      if (inCur) a.pendanaanModal += v;
    } else if (peran === 'CAMPURAN') {
      if (inCur) a.campuran += v;
    } else {
      if (!inCur) continue;
      a.tidakDikenali += v;
      a.tidakDikenaliDetail.push({
        tanggal: tgl,
        tipe: String(it.tipe || ''),
        kategori: String(it.kategori || ''),
        deskripsi: String(it.deskripsi || ''),
        metodePembayaran: String(it.metodePembayaran || ''),
        nominal: v,
        jenis: String(it.jenis || ''),
        alasan: _alasanBarisCd(it.jenis, it.tipe)
      });
    }
  }

  return a;
}

// Penjualan bersih = gross sales. Tidak ada diskon/refund terpisah di sistem.
function penjualanBersih(v) {
  return _num(v);
}

// Laba Bersih dalam satu tempat supaya rumus tidak tersebar di beberapa
// baris (risiko periode pembanding memakai rumus berbeda).
function _labaBersihFrom(o) {
  o = o || {};
  return penjualanBersih(o.omsetKotor)
    - _num(o.totalHPP)
    + _num(o.pendapatanLain)
    - _num(o.biayaOperasional)
    - _num(o.bebanNonOperasional);
}

function getCreditDebitByRange(token, startDate, endDate, cabangFilter) {
  return _guardToken(function () {
    var sess = _verifyToken(token, false);
    var filterCabang = _cabangEfektif(sess, cabangFilter);
    var ss = getSpreadsheet();
    var items = _readCreditDebitItems(ss, startDate, endDate, filterCabang);
    return { status: 'success', data: items, cabangAktif: filterCabang };
  });
}

// ============================================================
// SETUP HELPER
// ============================================================
function setupDashboard() {
  initSheets();
  Logger.log('Dashboard setup complete untuk ENV: ' + ACTIVE_ENV);
}