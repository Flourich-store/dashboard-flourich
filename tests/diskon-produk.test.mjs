import fs from 'node:fs';
import vm from 'node:vm';
import { targetGas } from './lib/jalur.mjs';

const rows = [
  ['ID Produk', 'Nama Produk', 'Stok', 'Harga', 'HPP'],
  ['P1', 'Produk Uji', 12, 15000, 8000]
];

function createSheet(initialRows) {
  const data = initialRows.map((row) => row.slice());
  const lastColumn = () => Math.max(0, ...data.map((row) => row.length));
  return {
    _data: data,
    getLastRow() { return data.length; },
    getLastColumn() { return lastColumn(); },
    getDataRange() {
      return {
        getValues() {
          const width = lastColumn();
          return data.map((row) => Array.from({ length: width }, (_, index) => row[index] ?? ''));
        }
      };
    },
    getRange(row, column, numRows, numColumns) {
      return {
        getValues() {
          return Array.from({ length: numRows || 1 }, (_, r) =>
            Array.from({ length: numColumns || 1 }, (_, c) => data[row - 1 + r]?.[column - 1 + c] ?? '')
          );
        },
        getValue() { return data[row - 1]?.[column - 1] ?? ''; },
        setValue(value) {
          while (data.length < row) data.push([]);
          data[row - 1][column - 1] = value;
          return this;
        },
        setValues(values) {
          values.forEach((valuesRow, r) => valuesRow.forEach((value, c) => {
            while (data.length < row + r) data.push([]);
            data[row - 1 + r][column - 1 + c] = value;
          }));
          return this;
        },
        setFontWeight() { return this; }
      };
    },
    appendRow(row) { data.push(row.slice()); }
  };
}

const produk = createSheet(rows);
const context = { Logger: { log() {} } };
vm.createContext(context);
vm.runInContext(fs.readFileSync(targetGas(), 'utf8'), context, { filename: 'Code.gs' });
context._verifyToken = () => ({ r: 'SUPER_ADMIN', c: '' });
context._guardToken = (callback) => callback();
context._cabangEfektif = () => '';
context._hitungNilaiStok = () => ({ nilaiStok: 96000, totalUnit: 12, rincian: [] });
context.getSpreadsheet = () => ({ getSheetByName: (name) => name === 'Produk' ? produk : null });

let passed = 0;
const failures = [];
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  LULUS ' + name);
  } catch (error) {
    failures.push(name);
    console.log('  GAGAL ' + name + ': ' + error.message);
  }
}
function equal(actual, expected, label) {
  if (actual !== expected) throw new Error(label + ': expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
}

test('createProduk menyimpan konfigurasi persen dan getProdukList meneruskannya', () => {
  const created = context.createProduk('token', {
    idProduk: 'P2', namaProduk: 'Produk Persen', stok: 5, harga: 20000, hpp: 10000,
    diskonAktif: true, tipeDiskon: 'PERSEN', nilaiDiskon: 15
  });
  equal(created.status, 'success', 'create status');
  const listed = context.getProdukList('token', '');
  const product = listed.products.find((item) => item.idProduk === 'P2');
  equal(product.diskonAktif, true, 'diskon aktif');
  equal(product.tipeDiskon, 'PERSEN', 'tipe diskon');
  equal(product.nilaiDiskon, 15, 'nilai diskon');
});

test('updateProduk menyimpan diskon nominal dan menonaktifkannya tanpa kehilangan konfigurasi', () => {
  const updated = context.updateProduk('token', 'P1', {
    diskonAktif: true, tipeDiskon: 'NOMINAL', nilaiDiskon: 2000, harga: 15000
  });
  equal(updated.status, 'success', 'update status');
  let listed = context.getProdukList('token', '');
  let product = listed.products.find((item) => item.idProduk === 'P1');
  equal(product.diskonAktif, true, 'status diskon');
  equal(product.tipeDiskon, 'NOMINAL', 'tipe diskon');
  equal(product.nilaiDiskon, 2000, 'nilai diskon');

  context.updateProduk('token', 'P1', { diskonAktif: false });
  listed = context.getProdukList('token', '');
  product = listed.products.find((item) => item.idProduk === 'P1');
  equal(product.diskonAktif, false, 'diskon dinonaktifkan');
  equal(product.nilaiDiskon, 2000, 'konfigurasi tersimpan untuk pengaktifan kembali');
});

test('CRUD menolak diskon aktif yang melampaui batas', () => {
  const percent = context.createProduk('token', {
    idProduk: 'BAD-P', namaProduk: 'Persen invalid', stok: 1, harga: 10000, hpp: 5000,
    diskonAktif: true, tipeDiskon: 'PERSEN', nilaiDiskon: 101
  });
  equal(percent.status, 'error', 'persen 101 ditolak');

  const nominal = context.updateProduk('token', 'P1', {
    diskonAktif: true, tipeDiskon: 'NOMINAL', nilaiDiskon: 15001, harga: 15000
  });
  equal(nominal.status, 'error', 'nominal melebihi harga ditolak');
});

console.log('\n' + passed + ' lulus, ' + failures.length + ' gagal');
if (failures.length) process.exitCode = 1;
