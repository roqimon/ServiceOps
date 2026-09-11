-- ==============================================================================
-- SERVICEOPS MULTI-CABANG SCHEMA (SUPABASE POSTGRESQL)
-- Jalankan skrip ini di: Supabase Dashboard -> SQL Editor -> New Query -> Run
-- ==============================================================================

-- 1. Buat Tabel Master Cabang
CREATE TABLE IF NOT EXISTS public.branches (
    code VARCHAR(10) PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    region VARCHAR(100),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Masukkan Daftar Cabang Resmi dari File Excel
INSERT INTO public.branches (code, name, region) VALUES
('PLB', 'Cabang Palembang', 'Sumatera Bagian Selatan'),
('JKT', 'Head Office Jakarta', 'Kantor Pusat'),
('SBY', 'Cabang Surabaya', 'Jawa Timur'),
('BLP', 'Cabang Balikpapan', 'Kalimantan Timur'),
('PKB', 'Cabang Pekanbaru', 'Riau & Sumatera Bagian Tengah'),
('BJM', 'Cabang Banjarmasin', 'Kalimantan Selatan'),
('SMD', 'Cabang Samarinda', 'Kalimantan Timur'),
('TBT', 'Site / Depo Tebing Tinggi', 'Sumatera Utara'),
('SDP', 'Site / Depo Sampit', 'Kalimantan Tengah'),
('SMG', 'Cabang Semarang', 'Jawa Tengah'),
('FRP', 'Site Project Freeport', 'Papua')
ON CONFLICT (code) DO NOTHING;

-- 2. Buat Tabel Penyimpanan Data Operasional Per Cabang
CREATE TABLE IF NOT EXISTS public.branch_databases (
    branch_code VARCHAR(10) PRIMARY KEY REFERENCES public.branches(code) ON DELETE CASCADE,
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    total_units INT DEFAULT 0,
    total_plans INT DEFAULT 0,
    last_sync TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Aktifkan Row Level Security (RLS)
ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.branch_databases ENABLE ROW LEVEL SECURITY;

-- 4. Kebijakan Akses (Policy):
-- Izinkan pembacaan data publik/anon untuk cabang
CREATE POLICY "Allow read branches" 
ON public.branches FOR SELECT USING (true);

CREATE POLICY "Allow read branch_databases" 
ON public.branch_databases FOR SELECT USING (true);

-- Izinkan update dan insert data cabang
CREATE POLICY "Allow insert branch_databases" 
ON public.branch_databases FOR INSERT WITH CHECK (true);

CREATE POLICY "Allow update branch_databases" 
ON public.branch_databases FOR UPDATE USING (true);

-- ==============================================================================
-- SELESAI! Tabel siap digunakan oleh seluruh cabang.
-- ==============================================================================
