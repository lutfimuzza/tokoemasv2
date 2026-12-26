# Toko Emas v2

Aplikasi manajemen toko perhiasan emas berbasis web (full-stack monorepo) dengan dukungan multi-cabang, sistem stok barang berbasis seri/barcode, POS (Penjualan & Buyback), Inventori & Stok Opname, Layanan Toko, Keuangan, CRM, dan Administrasi RBAC.

## Teknologi

- **Backend**: Node.js, Express 5, TypeScript, Prisma ORM, MySQL, Zod, Multer + Sharp
- **Frontend**: Next.js (App Router), React, TypeScript, Tailwind CSS, NextAuth v5, Lucide Icons

## Struktur Proyek

```text
tokoemasv2/
├── backend/          # REST API Express + Prisma (default port 4000)
│   ├── prisma/       # schema.prisma & seed.ts
│   └── src/          # modules/, middleware/, config/, utils/
├── frontend/         # Next.js App Router (default port 3000)
│   └── src/          # app/, components/, lib/
└── package.json      # Script root untuk menjalankan backend & frontend bersamaan
```

## Fitur Utama

1. **Dashboard** — Ringkasan aktivitas penjualan, stok, dan cabang aktif.
2. **POS (Point of Sale)**:
   - **Penjualan**: Scan QR/barcode atau cari seri, edit harga/gram, ongkos, diskon, model barang, foto khusus nota, serta dukungan **split pembayaran** (Tunai / Transfer / QRIS).
   - **Buyback**: **Nota Baru** (dari faktur aplikasi, masuk ke Daftar Pembelian sebagai Cucian Pembelian sebelum approve) dan **Nota Lama** (manual), dengan pilihan metode pembayaran (Tunai / Bank).
3. **Transaksi**:
   - **Daftar Penjualan**: Rincian faktur, barcode, foto nota, split pembayaran, dan modal detail.
   - **Daftar Pembelian**: Dikelompokkan per kode barang dengan aksi detail dan approve ke **Stok Tersedia** atau langsung **Rusak / Lebur**.
4. **Layanan Toko**: Pencatatan jasa perawatan, perbaikan, dan cuci barang pelanggan (status `Proses`, `Selesai`, `Diambil`, `Batal`) lengkap dengan foto.
5. **Inventori**:
   - **Stok Barang & Stok Per Seri**: Kode otomatis (`[KodeKadar][KodeJenis][Berat5Digit]`), manajemen seri per unit (barcode 5–7 digit, QR & barcode garis, baki, lokasi, foto, status).
   - **Kelola Barang**: Masuk Supplier (pending seri + default baki opsional), Pembelian Lain, Barang Keluar / Rusak-Lebur, Cucian Etalase (bulk), dan Pindah Baki.
   - **Histori Barang**: Pelacakan arus berat & jumlah barang harian.
   - **Stok Opname**: 3 mode terintegrasi (**SO Harian**, **SO Baki**, **SO Keseluruhan**) dengan blind-count dan rekonsiliasi otomatis berbasis timestamp transaksi berjalan.
6. **Keuangan**:
   - **Ringkasan Keuangan**: Saldo Kas Tunai & per Bank, serta laporan terpisah Penjualan, Buyback & Pembelian Lain, Pembelian Supplier, Barang Rusak/Lebur, Layanan, dan Arus Kas.
   - **Arus Kas**: Kas Masuk, Kas Keluar (Perpindahan Tunai ↔ Bank & Penarikan Tunai/Bank), dan Pengeluaran Toko.
   - **Histori Keuangan**: Arus uang harian lengkap dengan tab filter detail transaksi.
7. **CRM, Data Master, Pengaturan & Administrasi**: Manajemen Customer/Member, Master (Cabang, Kadar, Jenis Barang, Jenis Layanan, Jenis Pembelian, Supplier, Pembayaran, Bank, Lokasi, Baki + Kalibrasi Baki), Pengaturan Toko & Printer, serta Manajemen Role, Menu, Pengguna, dan Log Akses.

## Instalasi & Menjalankan Secara Lokal

### 1. Install Dependencies
```bash
npm run install:all
```

### 2. Konfigurasi Environment
Salin file `.env.example` di masing-masing folder:

- `backend/.env`:
  ```env
  PORT=4000
  DATABASE_URL="mysql://root:password@localhost:3306/tokoemasv2"
  JWT_SECRET="ganti-dengan-secret-panjang-minimal-32-karakter"
  JWT_EXPIRES_IN="12h"
  CORS_ORIGIN="http://localhost:3000"
  SEED_ADMIN_EMAIL="admin@tokoemas.local"
  SEED_ADMIN_PASSWORD="Admin123!"
  ```
- `frontend/.env.local` (atau `.env`):
  ```env
  NEXT_PUBLIC_API_URL=http://localhost:4000/api
  API_URL=http://localhost:4000/api
  AUTH_SECRET=ganti-dengan-string-acak-panjang
  AUTH_TRUST_HOST=true
  ```

### 3. Sinkronisasi Database & Seed
```bash
npm run prisma:generate
npm run prisma:push
npm run seed
```

### 4. Jalankan Development Server (Backend + Frontend)
```bash
npm run dev
```
- Frontend: `http://localhost:3000`
- Backend API: `http://localhost:4000/api`

## Script Lainnya

- `npm run typecheck` — Menjalankan TypeScript check pada `backend` dan `frontend`.
- `npm run build` — Build production untuk `backend` dan `frontend`.
