-- ==============================================================================
-- SERVICEOPS MULTI-CABANG SCHEMA (SUPABASE POSTGRESQL)
-- Jalankan skrip ini di: Supabase Dashboard -> SQL Editor -> New Query -> Run
-- ==============================================================================

-- 1. Buat Tabel Master Cabang dengan PIN Keamanan
CREATE TABLE IF NOT EXISTS public.branches (
    code VARCHAR(10) PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    region VARCHAR(100),
    pin VARCHAR(50) DEFAULT '1993',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Kebijakan Akses Cabang
ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow read branches" ON public.branches;
CREATE POLICY "Allow read branches" ON public.branches FOR SELECT USING (true);
DROP POLICY IF EXISTS "Allow insert branches" ON public.branches;
CREATE POLICY "Allow insert branches" ON public.branches FOR INSERT WITH CHECK (true);
DROP POLICY IF EXISTS "Allow update branches" ON public.branches;
CREATE POLICY "Allow update branches" ON public.branches FOR UPDATE USING (true);

-- 2. Masukkan Daftar Cabang Resmi dari File Excel
INSERT INTO public.branches (code, name, region, pin) VALUES
('HO',  'Head Office (Kantor Pusat)',        'Kantor Pusat - Super Admin', 'admin01'),
('PLB', 'Cabang Palembang',                  'Sumatera Bagian Selatan',    '1993'),
('JKT', 'Cabang Jakarta',                    'DKI Jakarta & Banten',       '1993'),
('SBY', 'Cabang Surabaya',                   'Jawa Timur',                 '1993'),
('BLP', 'Cabang Balikpapan',                 'Kalimantan Timur',           '1993'),
('PKB', 'Cabang Pekanbaru',                  'Riau & Sumatera Bagian Tengah', '1993'),
('BJM', 'Cabang Banjarmasin',                'Kalimantan Selatan',         '1993'),
('SMD', 'Cabang Samarinda',                  'Kalimantan Timur',           '1993'),
('TBT', 'Site / Depo Tebing Tinggi',         'Sumatera Utara',             '1993'),
('SDP', 'Site / Depo Sidrap',                'Sulawesi Selatan',           '1993'),
('SPT', 'Site / Depo Sampit',                'Kalimantan Tengah',          '1993'),
('SMG', 'Cabang Semarang',                   'Jawa Tengah',                '1993'),
('FRP', 'Site Project Freeport',             'Papua',                      '1993')
ON CONFLICT (code) DO UPDATE SET 
    name = EXCLUDED.name, 
    region = EXCLUDED.region,
    pin = EXCLUDED.pin;

-- 3. Buat Tabel Penyimpanan Data Operasional Per Cabang
CREATE TABLE IF NOT EXISTS public.branch_databases (
    branch_code VARCHAR(10) PRIMARY KEY REFERENCES public.branches(code) ON DELETE CASCADE,
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    total_units INT DEFAULT 0,
    total_plans INT DEFAULT 0,
    last_sync TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Aktifkan Keamanan Row Level Security (RLS) pada branch_databases
ALTER TABLE public.branch_databases ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow read branch_databases" ON public.branch_databases;
CREATE POLICY "Allow read branch_databases" ON public.branch_databases FOR SELECT USING (true);

DROP POLICY IF EXISTS "Allow insert branch_databases" ON public.branch_databases;
CREATE POLICY "Allow insert branch_databases" ON public.branch_databases FOR INSERT WITH CHECK (true);

DROP POLICY IF EXISTS "Allow update branch_databases" ON public.branch_databases;
CREATE POLICY "Allow update branch_databases" ON public.branch_databases FOR UPDATE USING (true);
