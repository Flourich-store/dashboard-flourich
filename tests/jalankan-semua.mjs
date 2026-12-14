// Jalankan seluruh gerbang tes repo ini dalam satu perintah.
//
//   node tests/jalankan-semua.mjs           ringkas (baris ringkasan per cek)
//   node tests/jalankan-semua.mjs --lengkap cetak semua output
//
// KODE KELUAR: 0 bila semua lulus, 1 bila ada yang gagal. Semua tes di folder
// ini sengaja tidak memakai framework: cukup `node <file>` tanpa dependensi.
//
// PENTING: gerbang ini harus tetap hijau di komputer mana pun tanpa perlu
// snapshot produksi. Repo ini publik dan tests/fixtures/ di-gitignore, jadi
// tidak ada tes di daftar CEK yang boleh membaca fixture. Tes yang memakai
// data produksi ada di *.lokal.mjs dan dijalankan terpisah.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const diSini = path.dirname(fileURLToPath(import.meta.url));
const lengkap = process.argv.includes('--lengkap');

const CEK = [
  { nama: 'diskon-produk',        file: 'diskon-produk.test.mjs',        soal: 'konfigurasi diskon produk dan preview harga akhir di dashboard' },
  { nama: 'add-penjualan',        file: 'add-penjualan.test.mjs',        soal: 'addPenjualan: baris tersimpan, HPP, qty 0 ditolak (Code.gs:960)' },
  { nama: 'pos-adapter',          file: 'pos-adapter.test.mjs',          soal: 'adapter POS->v2: deteksi, konversi, peta kanonik nama' },
  { nama: 'pos-laporan',          file: 'pos-laporan.test.mjs',          soal: 'laporan membaca baris v2 + gaya-POS dengan benar' },
  { nama: 'pos-multiitem',        file: 'pos-multiitem.test.mjs',        soal: 'checkout multi-item: ID di baris pertama / kosong tetap tercatat semua' },
  { nama: 'p2-nilai-stok',        file: 'p2-nilai-stok.test.mjs',        soal: 'Nilai Stok identik antara getProdukList dan getNilaiStok' },
  { nama: 'kpi-credit-debit',     file: 'kpi-credit-debit.test.mjs',     soal: 'KPI Credit/Debit: kolom Jenis, klasifikasi, Laba Bersih (data karangan)' },
  { nama: 'add-credit-debit',     file: 'add-credit-debit.test.mjs',     soal: 'addCreditDebit: kolom Jenis wajib, tulis berbasis nama header (data karangan)' },
  { nama: 'modal-mapping',        file: 'modal-mapping.test.mjs',        soal: 'pemetaan Modal vs Revisi Modal: prioritas Revisi, fallback Modal, tak tergantung urutan header (data karangan)' },
  { nama: 'panel-kpi-cd',         file: 'panel-kpi-cd.test.mjs',         soal: 'panel peringatan baris Credit/Debit belum terkategori di dashboard' },
  { nama: 'paginasi',             file: 'paginasi.test.mjs',             soal: 'paginasi tabel: 20 baris/halaman, reset saat filter berubah (data karangan)' },
  { nama: 'perf-p1',              file: 'perf-p1.test.mjs',              soal: 'invariant performa frontend (satu panggilan per muat)' },
  { nama: 'semua-data',           file: 'semua-data.test.mjs',           soal: 'login = semua data, filter aktif setelah tanggal dipilih (Overview/Penjualan/Grafik)' },
  { nama: 'login-theme',          file: 'login-theme.test.mjs',          soal: 'warna kartu login ikut tema terang/gelap' },
  { nama: 'responsive-mobile',    file: 'responsive-mobile.test.mjs',    soal: 'tata letak layar kecil' },
  { nama: 'tabel-geser',          file: 'tabel-geser.test.mjs',          soal: 'tabel ikut isi, tanpa potong "...", bisa digeser horizontal' },
  { nama: 'favicon',              file: 'favicon.test.mjs',              soal: 'favicon logo Flourich ter-embed di 3 halaman (PNG 192x192)' },
  { nama: 'pull-refresh',         file: 'pull-refresh.test.mjs',         soal: 'tarik layar untuk menyegarkan data di tempat, tanpa login ulang' },
  { nama: 'sesi-login',           file: 'sesi-login.test.mjs',           soal: 'sesi login bertahan saat browser di-refresh (localStorage + masa berlaku 30 menit)' },
  { nama: 'cabang-filter',       file: 'cabang-filter.test.mjs',       soal: 'laporan per cabang: kasir terkunci cabangnya, SUPER_ADMIN pilih semua/cabang' },
  { nama: 'header-mobile',       file: 'header-mobile.test.mjs',       soal: 'header HP: logo tidak menyusut, username/status/tombol tidak terpotong' },
  { nama: 'teks-mobile',         file: 'teks-mobile.test.mjs',         soal: 'teks HP 320-390px: nama cabang di select & subjudul tile aksi cepat tidak terpotong' },
  { nama: 'cabang-modul',        file: 'cabang-modul.test.mjs',        soal: 'filter cabang di semua modul: Credit/Debit, produk, nilai stok, role' },
  { nama: 'login-cabang',         file: 'login-cabang.test.mjs',         soal: 'checkLogin: kolom dari header, cabang di token, SUPER_ADMIN tidak bergeser' },
  { nama: 'navigasi-landing',     file: 'navigasi-landing.test.mjs',     soal: 'tombol Kembali ke Landing Page benar-benar pindah (tanpa duplikat fungsi)' },
  { nama: 'tombol-landing',       file: 'tombol-landing.test.mjs',       soal: 'tombol Masuk ke Dashboard bisa diklik (dekorasi tidak menutupi)' },
  { nama: 'tema-landing',         file: 'tema-landing.test.mjs',         soal: 'sinkronisasi tema landing page dengan dashboard (terang & gelap)' },
  { nama: 'mutasi-perf12',        file: 'mutasi-perf12.mjs',             soal: 'assertion perf benar-benar menangkap pelanggaran' },
  { nama: 'cek-statis',           file: 'cek-statis.mjs',                soal: 'sintaks blok script + daftar nama fungsi' },
  { nama: 'sapaan-komentar',      file: 'sapaan-komentar.mjs',           soal: 'kode yang tertelan komentar' },
  { nama: 'sapaan-identitas',     file: 'sapaan-identitas.mjs',          soal: 'identifier dipakai tanpa deklarasi' },
  { nama: 'histogram-karakter',   file: 'histogram-karakter.mjs',        soal: 'karakter asing baru yang menyelinap' }
];

const bersihkan = (s) => s.replace(/\u001b\[[0-9;]*m/g, '').replace(/\r/g, '');

function ringkas(teks) {
  const baris = bersihkan(teks).split('\n').map((b) => b.trim()).filter((b) => b !== '');
  // Cari baris ringkasan: yang memuat jumlah lulus/gagal.
  const jumlah = baris.find((b) => /lulus,\s*\d+\s+gagal/i.test(b) || /DARI\s+\d+\s+TEST\s+GAGAL/i.test(b));
  if (jumlah) return jumlah;
  const baik = baris.find((b) => /SEMUA LOLOS|BERSIH|mutasi tertangkap/i.test(b));
  if (baik) return baik;
  return baris.length ? baris[baris.length - 1] : '(tanpa output)';
}

let gagal = 0;
const hasil = [];
for (const c of CEK) {
  const jalankan = spawnSync(process.execPath, [path.join(diSini, c.file)], { encoding: 'utf8' });
  const out = (jalankan.stdout || '') + (jalankan.stderr || '');
  const kode = jalankan.status === null ? 1 : jalankan.status;
  const lulus = kode === 0;
  if (!lulus) gagal++;
  hasil.push({ cek: c, lulus, kode, out, ringkas: ringkas(out) });
}

console.log('=== GERBANG TES FLOURICH DASHBOARD ===');
console.log('');
for (const h of hasil) {
  console.log((h.lulus ? 'LULUS  ' : 'GAGAL  ') + h.cek.nama.padEnd(19) + h.ringkas);
  console.log('       ' + h.cek.soal);
  if (!h.lulus || lengkap) {
    for (const b of bersihkan(h.out).split('\n')) if (b.trim() !== '') console.log('       | ' + b);
  }
  console.log('');
}

const total = hasil.length;
console.log('=== ' + (total - gagal) + '/' + total + ' cek lulus ===');
process.exit(gagal === 0 ? 0 : 1);
