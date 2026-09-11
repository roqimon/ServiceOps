const fs = require('fs');
const path = require('path');
const xlsx = require('xlsx');

const excelPath = 'C:/Users/Workplus/Downloads/Copy of _Performance Monitoring_FGCPS_update 11 08.xlsx';
const dataDir = path.resolve(__dirname, '../data');

if (!fs.existsSync(excelPath)) {
  console.error('File Excel tidak ditemukan:', excelPath);
  process.exit(1);
}

const wb = xlsx.readFile(excelPath);
const ws = wb.Sheets['FGC_PS 2020sd2026'];
if (!ws) {
  console.error('Sheet FGC_PS 2020sd2026 tidak ditemukan di Excel!');
  process.exit(1);
}

const data = xlsx.utils.sheet_to_json(ws, { header: 1, defval: '' });
console.log('Total baris di sheet FGC_PS 2020sd2026:', data.length);

function excelDate(v) {
  if (!v) return '';
  if (typeof v === 'number' && v > 20000) {
    const d = new Date(Math.round((v - 25569) * 86400 * 1000));
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  const s = String(v).trim();
  const m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
  const ddmmyyyy = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (ddmmyyyy) return ddmmyyyy[3] + '-' + ddmmyyyy[2].padStart(2, '0') + '-' + ddmmyyyy[1].padStart(2, '0');
  return '';
}

function addDays(iso, days) {
  if (!iso) return '';
  const d = new Date(iso + 'T00:00:00Z');
  if (isNaN(d.getTime())) return '';
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function addMonths(iso, months) {
  if (!iso) return '';
  const d = new Date(iso + 'T00:00:00Z');
  if (isNaN(d.getTime())) return '';
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

function cleanModel(m) {
  if (!m) return 'Unit';
  let s = String(m).split('/')[0].trim();
  if (/BP521|BP511|ATEX/i.test(s)) return 'ATEX';
  s = s.replace(/^(KUBOTA|KOMATSU|ALLMAKES|WECHAI|KIRLOSKAR)\s+/i, '');
  s = s.replace(/^(FARM TRACTOR|TRACTOR|TRAKTOR|FORKLIFT DIESEL|FORKLIFT BATTERY|FORKLIFT|CRAWLER TRANSPORTER|LIGHT TOWER|COMBINE HARVESTER|GENSET CAP|GENSET)\s+/i, '');
  s = s.replace(/\s*\+\s*2CV$/i, '');
  s = s.replace(/\s+STANDARD$/i, '');
  return s.trim() || String(m).split('/')[0].trim();
}

function inferProductFamily(model, serial) {
  const m = String(model || '').toUpperCase();
  const s = String(serial || '').toUpperCase();
  if (m.includes('KUBOTA') || m.includes('DC') || m.includes('L4') || m.includes('L5') || m.includes('M9') || m.includes('MU') || m.includes('MX') || s.startsWith('KBH') || s.startsWith('KBUL') || s.startsWith('KBU')) return 'Kubota';
  if (m.includes('FORKLIFT') || m.includes('FD') || m.includes('FB') || m.includes('FH')) return 'Komatsu Forklift';
  if (m.includes('GENSET') || m.includes('EGS') || m.includes('KIR') || m.includes('WS') || m.includes('AMP')) return 'Komatsu Genset';
  if (m.includes('ATEX') || m.includes('BP') || m.includes('SL') || m.includes('TRANSPORTER')) return 'ATEX Transporter';
  return 'Komatsu Forklift';
}

const BRANCH_HUB_MAP = {
  PLB: { city: 'Palembang', zone: 'Zona Palembang' },
  SDP: { city: 'Sidrap', zone: 'Zona Sidrap' },
  BJM: { city: 'Banjarmasin', zone: 'Zona Banjarmasin' },
  TBT: { city: 'Tebing Tinggi', zone: 'Zona Tebing Tinggi' },
  BLP: { city: 'Balikpapan', zone: 'Zona Balikpapan' },
  SMD: { city: 'Samarinda', zone: 'Zona Samarinda' },
  PKB: { city: 'Pekanbaru', zone: 'Zona Pekanbaru' },
  SBY: { city: 'Surabaya', zone: 'Zona Surabaya' },
  JKT: { city: 'Jakarta', zone: 'Zona Jakarta' },
  FRP: { city: 'Timika', zone: 'Zona Timika' },
  SPT: { city: 'Sampit', zone: 'Zona Sampit' },
  SMG: { city: 'Semarang', zone: 'Zona Semarang' },
};

function assignBranch(r) {
  let plant = String(r[15] || '').trim().toUpperCase();
  const route = String(r[7] || '').trim().toUpperCase();
  const custName = String(r[9] || '').trim();
  const rawAddr = [r[10], r[11], r[12]].filter(Boolean).join(' ');
  const upperAddr = rawAddr.toUpperCase();
  const upperCust = custName.toUpperCase();

  // 1. New Britain Palm Oil Limited / Solomon Islands -> JKT (instruksi spesifik user)
  if (upperCust.includes('NEW BRITAIN') || upperAddr.includes('HONIARA') || upperAddr.includes('SOLOMON')) {
    return 'JKT';
  }

  // 2. Site Adaro Tabalong di bawah Cabang BJM
  if (plant === 'ADR') return 'BJM';

  // 3. Khusus regional plant yang punya anomali rute pengiriman fisik di SAP
  if (route === 'TBTTBT' || route === 'TBTMDN') {
    return 'TBT';
  }
  if (plant === 'PLB') {
    if (upperAddr.includes('SAMARINDA')) return 'SMD';
    if (upperAddr.includes('BANJARBARU') || upperAddr.includes('BANJARMASIN')) return 'BJM';
    return 'PLB';
  }
  if (['SDP', 'BJM', 'TBT', 'SBY', 'SMD', 'BLP', 'FRP', 'PKB', 'SMG', 'SPT'].includes(plant)) {
    return plant;
  }

  // 4. Untuk Plant JKT dan Plant Kosong (billing via HO):
  // Cek apakah lokasi fisik di Jawa Barat / DKI Jakarta -> tetap JKT
  const isJabar = upperAddr.includes('SUMEDANG') || upperAddr.includes('KARAWANG') || upperAddr.includes('PURWAKARTA') || upperAddr.includes('SUBANG') || upperAddr.includes('CIREBON') || upperAddr.includes('BOGOR') || upperAddr.includes('DEPOK') || upperAddr.includes('BEKASI') || upperAddr.includes('BANDUNG') || upperAddr.includes('SUKABUMI') || upperAddr.includes('CIANJUR') || upperAddr.includes('JAKARTA') || upperAddr.includes('TANGERANG') || upperAddr.includes('BANTEN') || upperAddr.includes('INDRAMAYU') || upperAddr.includes('MAJALENGKA') || upperAddr.includes('KUNINGAN') || upperAddr.includes('GARUT') || upperAddr.includes('TASIKMALAYA') || upperAddr.includes('CIAMIS') || upperAddr.includes('PANGANDARAN');

  // Cek Shipment Route
  let routed = '';
  if (route.startsWith('JKT') || route.startsWith('JAK')) {
    if (route.includes('SPT') || route.endsWith('SPT')) routed = 'SPT';
    else if (route.includes('TBT') || route.endsWith('TBT') || route.endsWith('MDN')) routed = 'TBT';
    else if (route.includes('PLB') || route.endsWith('PLB')) routed = 'PLB';
    else if (route.includes('SBY') || route.endsWith('SBY')) routed = 'SBY';
    else if (route.includes('SMG') || route.endsWith('SMG')) routed = 'SMG';
    else if (route.includes('BJM') || route.endsWith('BJM')) routed = 'BJM';
    else if (route.includes('PKB') || route.endsWith('PKB') || route.endsWith('PDG')) routed = 'PKB';
    else if (route.includes('SMD') || route.endsWith('SMD') || route.endsWith('TJR')) routed = 'SMD';
    else if (route.includes('BLP') || route.endsWith('BLP')) routed = 'BLP';
    else if (route.includes('SDP') || route.endsWith('SDP') || route.endsWith('MKS')) routed = 'SDP';
    else if (route.includes('FRP') || route.endsWith('FRP') || route.endsWith('TIM') || route.endsWith('MRK')) routed = 'FRP';
  } else if (route === 'CBPTJR') {
    routed = 'SMD';
  } else if (route === 'SDPSDP') {
    routed = 'SDP';
  } else if (route === 'TBTSPT') {
    routed = 'SPT';
  } else if (route === 'TBTPLB') {
    routed = 'PLB';
  }

  if (routed) {
    if (isJabar && routed === 'JKT') return 'JKT';
    return routed;
  }

  // Cek kata kunci alamat daerah
  if (upperAddr.includes('SAMARINDA') || upperAddr.includes('KUTAI') || upperAddr.includes('SANGATTA') || upperAddr.includes('BERAU')) return 'SMD';
  if (upperAddr.includes('BANJARMASIN') || upperAddr.includes('BANJARBARU') || upperAddr.includes('TABALONG')) return 'BJM';
  if (upperAddr.includes('BALIKPAPAN') || upperAddr.includes('PASIR') || upperAddr.includes('PENAJAM')) return 'BLP';
  if (upperAddr.includes('MEDAN') || upperAddr.includes('DELI SERDANG') || upperAddr.includes('TEBING TINGGI') || upperAddr.includes('LABURA') || upperAddr.includes('LABUHAN')) return 'TBT';
  if (upperAddr.includes('PALEMBANG') || upperAddr.includes('MUARA ENIM') || upperAddr.includes('LAHAT') || upperAddr.includes('BANYUASIN') || upperAddr.includes('LAMPUNG') || upperAddr.includes('JAMBI') || upperAddr.includes('BENGKULU') || upperAddr.includes('BANGKA') || upperAddr.includes('BELITUNG') || upperAddr.includes('SEKAYU') || upperAddr.includes('SUNGAI LILIN') || upperAddr.includes('BAYUNG LENCIR')) return 'PLB';
  if (upperAddr.includes('PEKANBARU') || upperAddr.includes('DUMAI') || upperAddr.includes('RIAU') || upperAddr.includes('PADANG')) return 'PKB';
  if (upperAddr.includes('SIDRAP') || upperAddr.includes('MAKASSAR') || upperAddr.includes('LUWU') || upperAddr.includes('WAJO') || upperAddr.includes('SULAWESI') || upperAddr.includes('PANGKAJENE')) return 'SDP';
  if (upperAddr.includes('SURABAYA') || upperAddr.includes('GRESIK') || upperAddr.includes('JEMBER') || upperAddr.includes('SIDOARJO') || upperAddr.includes('JAWA TIMUR')) return 'SBY';
  if (upperAddr.includes('SEMARANG') || upperAddr.includes('DEMAK') || upperAddr.includes('KUDUS') || upperAddr.includes('SOLO') || upperAddr.includes('BANYUMAS') || upperAddr.includes('KARANGANYAR') || upperAddr.includes('CILACAP') || upperAddr.includes('JAWA TENGAH')) return 'SMG';
  if (upperAddr.includes('TIMIKA') || upperAddr.includes('MERAUKE') || upperAddr.includes('PAPUA') || upperAddr.includes('FREEPORT')) return 'FRP';
  if (upperAddr.includes('SAMPIT') || upperAddr.includes('KOTAWARINGIN') || upperAddr.includes('KALIMANTAN TENGAH')) return 'SPT';

  // Default
  if (isJabar) return 'JKT';
  if (plant === 'JKT') return 'JKT';
  return 'PLB';
}

function resolveLocation(r, branch) {
  const cust = String(r[9] || '').trim().toUpperCase();
  const rawAddr = [r[10], r[11], r[12]].filter(Boolean).join(' ');
  const upper = (cust + ' ' + rawAddr).toUpperCase();

  if (cust.includes('NEW BRITAIN') || upper.includes('HONIARA') || upper.includes('SOLOMON')) {
    return { loc: 'Honiara, Solomon Islands', zone: 'Zona Luar Negeri (Ekspor)' };
  }

  // 0. Corporate Site Geo Map (Customer dengan kantor pusat HO Jakarta tapi operasional di cabang daerah)
  if (branch === 'PLB') {
    if (cust.includes('HINDOLI') || cust.includes('GUTHRIE PECCONINA') || cust.includes('MUKTI JAYA')) return { loc: 'Sungai Lilin', zone: 'Zona Sungai Lilin' };
    if (cust.includes('PAMA PERSADA')) return { loc: 'Tanjung Enim', zone: 'Zona Muara Enim' };
    if (cust.includes('ANTAREJA') || cust.includes('PUTRA PERKASA') || cust.includes('PETROSEA') || cust.includes('REZEKI BERSAMA') || cust.includes('MUSI HUTAN') || cust.includes('PERTAMINA GEOTHERMAL') || cust.includes('KERETA API INDONESIA')) return { loc: 'Muara Enim', zone: 'Zona Muara Enim' };
    if (cust.includes('BUKIT PEMBANGKIT')) return { loc: 'Lahat', zone: 'Zona Lahat' };
    if (cust.includes('KIRANA MUSI') || cust.includes('MUSI BANYUASIN INDAH') || cust.includes('PINAGO UTAMA')) return { loc: 'Sekayu', zone: 'Zona Sekayu' };
    if (cust.includes('PINANG WITMAS')) return { loc: 'Bayung Lencir', zone: 'Zona Bayung Lencir' };
    if (cust.includes('GASING') || cust.includes('DJAM SAWIT') || cust.includes('MANGGAR JAYA') || cust.includes('TANIA SELATAN') || cust.includes('BULUH CAWANG') || cust.includes('SUMBER TERANG')) return { loc: 'Banyuasin', zone: 'Zona Banyuasin' };
    if (cust.includes('ALAM KARYA') || cust.includes('AGRO MAKMUR') || cust.includes('STEELINDO') || cust.includes('SAHABAT MEWAH')) return { loc: 'Belitung', zone: 'Zona Belitung' };
    if (cust.includes('SAWINDO') || cust.includes('KENCANA SAWIT') || cust.includes('SARIWIGUNA') || cust.includes('TIMAH') || cust.includes('PERLANG')) return { loc: 'Bangka', zone: 'Zona Bangka' };
    if (cust.includes('ARUM MAKMUR') || cust.includes('DHIO WIRA') || cust.includes('SAWIT JUJUHAN') || cust.includes('KUMALA JAMBI') || cust.includes('DELIMUDA') || cust.includes('DASA ANUGRAH') || cust.includes('INTI INDOSAWIT') || cust.includes('BRAHMA BINABAKTI') || cust.includes('BUKIT BINTANG') || cust.includes('A&T ENGINEERING')) return { loc: 'Jambi', zone: 'Zona Jambi' };
    if (cust.includes('AGUNG PRATAMA') || cust.includes('SEJAHTERA KARYA') || cust.includes('KENDI ARINDO') || cust.includes('TEGUHWIBAWA') || cust.includes('BUMI JAYA SEJATI') || cust.includes('BUKIT KENCANA') || cust.includes('GUNUNG MADU')) return { loc: 'Lampung', zone: 'Zona Lampung' };
    if (cust.includes('ASTRA INTERNATIONAL') || cust.includes('DINAMIKA SELARAS') || cust.includes('SELUMA SAWIT') || cust.includes('KARYA SAWITINDO')) return { loc: 'Bengkulu', zone: 'Zona Bengkulu' };
    if (cust.includes('BINA SAINS')) return { loc: 'Lubuk Linggau', zone: 'Zona Lubuk Linggau' };
    if (cust.includes('UNITED TRACTORS') || cust.includes('BANK INDONESIA') || cust.includes('BINA PERTIWI') || cust.includes('SINERGI PROPERTI') || cust.includes('ABIPUTRA') || cust.includes('TARA BINTANG')) return { loc: 'Palembang', zone: 'Zona Palembang' };
  } else if (branch === 'SDP') {
    if (cust.includes('BERLIAN SAMUDERA') || cust.includes('UNITED TRACTORS') || cust.includes('KURNIA KARYA')) return { loc: 'Makassar', zone: 'Zona Makassar' };
    if (cust.includes('PETROSEA') || cust.includes('PAMA PERSADA')) return { loc: 'Sidrap', zone: 'Zona Sidrap' };
  } else if (branch === 'BJM') {
    if (cust.includes('PAMA PERSADA') || cust.includes('PETROSEA') || cust.includes('ADARO') || cust.includes('AMANAH JAYA')) return { loc: 'Tabalong', zone: 'Zona Tabalong' };
    if (cust.includes('KALIMANTAN PRIMA') || cust.includes('KPP')) return { loc: 'Banjarbaru', zone: 'Zona Banjarbaru' };
  } else if (branch === 'SMD') {
    if (cust.includes('PAMA PERSADA')) return { loc: 'Sangatta', zone: 'Zona Kutai Timur' };
    if (cust.includes('ETAM BERSAMA') || cust.includes('KARYA BHUMI')) return { loc: 'Samarinda', zone: 'Zona Samarinda' };
    if (cust.includes('BERAU COAL') || cust.includes('NATURA PASIFIC')) return { loc: 'Berau', zone: 'Zona Berau' };
  } else if (branch === 'BLP') {
    if (cust.includes('SIMS JAYA KALTIM')) return { loc: 'Pasir', zone: 'Zona Pasir' };
    if (cust.includes('KAYAN PLANTATION') || cust.includes('PESONA KHATULISTIWA')) return { loc: 'Bulungan', zone: 'Zona Bulungan' };
    if (cust.includes('NUNUKAN JAYA')) return { loc: 'Nunukan', zone: 'Zona Nunukan' };
  } else if (branch === 'FRP') {
    if (cust.includes('BIO INTI') || cust.includes('RIMBUN SAWIT')) return { loc: 'Merauke', zone: 'Zona Merauke' };
  } else if (branch === 'PKB') {
    if (cust.includes('PACIFIC INDOPALM')) return { loc: 'Dumai', zone: 'Zona Dumai' };
  }

  // Cek kata kunci kota/kabupaten
  const CITIES = [
    { k: 'SUMEDANG', loc: 'Sumedang', zone: 'Zona Sumedang' },
    { k: 'KARAWANG', loc: 'Karawang', zone: 'Zona Karawang' },
    { k: 'PURWAKARTA', loc: 'Purwakarta', zone: 'Zona Purwakarta' },
    { k: 'SUBANG', loc: 'Subang', zone: 'Zona Subang' },
    { k: 'CIREBON', loc: 'Cirebon', zone: 'Zona Cirebon' },
    { k: 'BOGOR', loc: 'Bogor', zone: 'Zona Bogor' },
    { k: 'DEPOK', loc: 'Depok', zone: 'Zona Depok' },
    { k: 'BEKASI', loc: 'Bekasi', zone: 'Zona Bekasi' },
    { k: 'BANDUNG', loc: 'Bandung', zone: 'Zona Bandung' },
    { k: 'SUKABUMI', loc: 'Sukabumi', zone: 'Zona Sukabumi' },
    { k: 'CIANJUR', loc: 'Cianjur', zone: 'Zona Cianjur' },
    { k: 'TANGERANG', loc: 'Tangerang', zone: 'Zona Tangerang' },
    { k: 'DURI KOSAMBI', loc: 'Jakarta', zone: 'Zona Jakarta' },
    { k: 'CENGKARENG', loc: 'Jakarta', zone: 'Zona Jakarta' },
    { k: 'JAKARTA', loc: 'Jakarta', zone: 'Zona Jakarta' },

    { k: 'SIDRAP', loc: 'Sidrap', zone: 'Zona Sidrap' },
    { k: 'MAKASSAR', loc: 'Makassar', zone: 'Zona Makassar' },
    { k: 'LUWU', loc: 'Luwu', zone: 'Zona Luwu' },
    { k: 'WAJO', loc: 'Wajo', zone: 'Zona Wajo' },
    { k: 'PINRANG', loc: 'Pinrang', zone: 'Zona Pinrang' },
    { k: 'ENREKANG', loc: 'Enrekang', zone: 'Zona Enrekang' },
    { k: 'MAROS', loc: 'Maros', zone: 'Zona Maros' },
    { k: 'PANGKEP', loc: 'Pangkep', zone: 'Zona Pangkep' },
    { k: 'PANGKAJENE', loc: 'Pangkep', zone: 'Zona Pangkep' },
    { k: 'GOWA', loc: 'Gowa', zone: 'Zona Gowa' },
    { k: 'BONE', loc: 'Bone', zone: 'Zona Bone' },
    { k: 'BULUKUMBA', loc: 'Bulukumba', zone: 'Zona Bulukumba' },
    { k: 'PAREPARE', loc: 'Parepare', zone: 'Zona Parepare' },

    { k: 'BANJARMASIN', loc: 'Banjarmasin', zone: 'Zona Banjarmasin' },
    { k: 'BANJARBARU', loc: 'Banjarbaru', zone: 'Zona Banjarbaru' },
    { k: 'TABALONG', loc: 'Tabalong', zone: 'Zona Tabalong' },
    { k: 'ADARO', loc: 'Tabalong', zone: 'Zona Tabalong' },
    { k: 'BATULICIN', loc: 'Batulicin', zone: 'Zona Batulicin' },
    { k: 'KOTABARU', loc: 'Kotabaru', zone: 'Zona Kotabaru' },
    { k: 'TANAH BUMBU', loc: 'Tanah Bumbu', zone: 'Zona Tanah Bumbu' },

    { k: 'BALIKPAPAN', loc: 'Balikpapan', zone: 'Zona Balikpapan' },
    { k: 'PASIR', loc: 'Pasir', zone: 'Zona Pasir' },
    { k: 'PASER', loc: 'Pasir', zone: 'Zona Pasir' },
    { k: 'PENAJAM', loc: 'Penajam', zone: 'Zona Penajam' },
    { k: 'BULUNGAN', loc: 'Bulungan', zone: 'Zona Bulungan' },
    { k: 'TARAKAN', loc: 'Tarakan', zone: 'Zona Tarakan' },
    { k: 'NUNUKAN', loc: 'Nunukan', zone: 'Zona Nunukan' },

    { k: 'SAMARINDA', loc: 'Samarinda', zone: 'Zona Samarinda' },
    { k: 'SANGATTA', loc: 'Sangatta', zone: 'Zona Sangatta' },
    { k: 'KUTAI TIMUR', loc: 'Kutai Timur', zone: 'Zona Kutai Timur' },
    { k: 'KUTAI KARTANEGARA', loc: 'Kutai Kartanegara', zone: 'Zona Kutai Kartanegara' },
    { k: 'KUTAI BARAT', loc: 'Kutai Barat', zone: 'Zona Kutai Barat' },
    { k: 'BERAU', loc: 'Berau', zone: 'Zona Berau' },
    { k: 'BONTANG', loc: 'Bontang', zone: 'Zona Bontang' },

    { k: 'TEBING TINGGI', loc: 'Tebing Tinggi', zone: 'Zona Tebing Tinggi' },
    { k: 'MEDAN', loc: 'Medan', zone: 'Zona Medan' },
    { k: 'DELI SERDANG', loc: 'Deli Serdang', zone: 'Zona Deli Serdang' },
    { k: 'SERDANG BEDAGAI', loc: 'Serdang Bedagai', zone: 'Zona Serdang Bedagai' },
    { k: 'LABUHAN BATU', loc: 'Labuhan Batu', zone: 'Zona Labuhan Batu' },
    { k: 'LABURA', loc: 'Labuhan Batu Utara', zone: 'Zona Labuhan Batu' },
    { k: 'ASAHAN', loc: 'Asahan', zone: 'Zona Asahan' },
    { k: 'KISARAN', loc: 'Kisaran', zone: 'Zona Kisaran' },
    { k: 'SIANTAR', loc: 'Pematang Siantar', zone: 'Zona Pematang Siantar' },
    { k: 'ACEH', loc: 'Banda Aceh', zone: 'Zona Aceh' },

    { k: 'MUARA ENIM', loc: 'Muara Enim', zone: 'Zona Muara Enim' },
    { k: 'TANJUNG ENIM', loc: 'Tanjung Enim', zone: 'Zona Muara Enim' },
    { k: 'LAHAT', loc: 'Lahat', zone: 'Zona Lahat' },
    { k: 'SEKAYU', loc: 'Sekayu', zone: 'Zona Sekayu' },
    { k: 'SUNGAI LILIN', loc: 'Sungai Lilin', zone: 'Zona Sungai Lilin' },
    { k: 'BAYUNG LENCIR', loc: 'Bayung Lencir', zone: 'Zona Bayung Lencir' },
    { k: 'BANYUASIN', loc: 'Banyuasin', zone: 'Zona Banyuasin' },
    { k: 'PRABUMULIH', loc: 'Prabumulih', zone: 'Zona Prabumulih' },
    { k: 'OGAN ILIR', loc: 'Ogan Ilir', zone: 'Zona Ogan Ilir' },
    { k: 'KAYUAGUNG', loc: 'Kayuagung', zone: 'Zona Kayuagung' },
    { k: 'BATURAJA', loc: 'Baturaja', zone: 'Zona Baturaja' },
    { k: 'LUBUK LINGGAU', loc: 'Lubuk Linggau', zone: 'Zona Lubuk Linggau' },
    { k: 'BANGKA', loc: 'Bangka', zone: 'Zona Bangka' },
    { k: 'PANGKALPINANG', loc: 'Pangkalpinang', zone: 'Zona Bangka' },
    { k: 'BELITUNG', loc: 'Belitung', zone: 'Zona Belitung' },
    { k: 'TANJUNG PANDAN', loc: 'Tanjung Pandan', zone: 'Zona Belitung' },
    { k: 'JAMBI', loc: 'Jambi', zone: 'Zona Jambi' },
    { k: 'LAMPUNG', loc: 'Lampung', zone: 'Zona Lampung' },
    { k: 'BENGKULU', loc: 'Bengkulu', zone: 'Zona Bengkulu' },
    { k: 'PALEMBANG', loc: 'Palembang', zone: 'Zona Palembang' },

    { k: 'PEKANBARU', loc: 'Pekanbaru', zone: 'Zona Pekanbaru' },
    { k: 'DUMAI', loc: 'Dumai', zone: 'Zona Dumai' },
    { k: 'DURI', loc: 'Duri', zone: 'Zona Duri' },
    { k: 'SIAK', loc: 'Siak', zone: 'Zona Siak' },
    { k: 'PELALAWAN', loc: 'Pelalawan', zone: 'Zona Pelalawan' },
    { k: 'KAMPAR', loc: 'Kampar', zone: 'Zona Kampar' },
    { k: 'PADANG', loc: 'Padang', zone: 'Zona Padang' },

    { k: 'SURABAYA', loc: 'Surabaya', zone: 'Zona Surabaya' },
    { k: 'SIDOARJO', loc: 'Sidoarjo', zone: 'Zona Sidoarjo' },
    { k: 'GRESIK', loc: 'Gresik', zone: 'Zona Gresik' },
    { k: 'MOJOKERTO', loc: 'Mojokerto', zone: 'Zona Mojokerto' },
    { k: 'PASURUAN', loc: 'Pasuruan', zone: 'Zona Pasuruan' },
    { k: 'MALANG', loc: 'Malang', zone: 'Zona Malang' },
    { k: 'JEMBER', loc: 'Jember', zone: 'Zona Jember' },
    { k: 'BANYUWANGI', loc: 'Banyuwangi', zone: 'Zona Banyuwangi' },

    { k: 'SEMARANG', loc: 'Semarang', zone: 'Zona Semarang' },
    { k: 'DEMAK', loc: 'Demak', zone: 'Zona Demak' },
    { k: 'KUDUS', loc: 'Kudus', zone: 'Zona Kudus' },
    { k: 'SOLO', loc: 'Solo', zone: 'Zona Solo' },
    { k: 'SURAKARTA', loc: 'Solo', zone: 'Zona Solo' },
    { k: 'CILACAP', loc: 'Cilacap', zone: 'Zona Cilacap' },
    { k: 'BANYUMAS', loc: 'Banyumas', zone: 'Zona Banyumas' },
    { k: 'PURWOKERTO', loc: 'Purwokerto', zone: 'Zona Purwokerto' },

    { k: 'TIMIKA', loc: 'Timika', zone: 'Zona Timika' },
    { k: 'MIMIKA', loc: 'Timika', zone: 'Zona Timika' },
    { k: 'TEMBAGAPURA', loc: 'Timika', zone: 'Zona Timika' },
    { k: 'FREEPORT', loc: 'Timika', zone: 'Zona Timika' },
    { k: 'MERAUKE', loc: 'Merauke', zone: 'Zona Merauke' },
    { k: 'SORONG', loc: 'Sorong', zone: 'Zona Sorong' },
    { k: 'JAYAPURA', loc: 'Jayapura', zone: 'Zona Jayapura' },

    { k: 'SAMPIT', loc: 'Sampit', zone: 'Zona Sampit' },
    { k: 'KOTAWARINGIN', loc: 'Sampit', zone: 'Zona Sampit' },
    { k: 'PANGKALAN BUN', loc: 'Pangkalan Bun', zone: 'Zona Pangkalan Bun' },
    { k: 'PALANGKA RAYA', loc: 'Palangka Raya', zone: 'Zona Palangka Raya' },
  ];

  const BRANCH_ALLOWED_LOCS = {
    SDP: new Set(['Sidrap', 'Makassar', 'Luwu', 'Wajo', 'Pinrang', 'Enrekang', 'Maros', 'Pangkep', 'Gowa', 'Bone', 'Bulukumba', 'Parepare', 'Palu', 'Kendari', 'Manado']),
    PLB: new Set(['Palembang', 'Muara Enim', 'Tanjung Enim', 'Lahat', 'Banyuasin', 'Sekayu', 'Sungai Lilin', 'Bayung Lencir', 'Prabumulih', 'Ogan Ilir', 'Kayuagung', 'Baturaja', 'Lubuk Linggau', 'Bangka', 'Belitung', 'Tanjung Pandan', 'Pangkalpinang', 'Jambi', 'Lampung', 'Bengkulu']),
    BJM: new Set(['Banjarmasin', 'Banjarbaru', 'Tabalong', 'Batulicin', 'Kotabaru', 'Tanah Bumbu', 'Sampit', 'Pangkalan Bun', 'Palangka Raya']),
    BLP: new Set(['Balikpapan', 'Pasir', 'Penajam', 'Bulungan', 'Tarakan', 'Nunukan']),
    SMD: new Set(['Samarinda', 'Sangatta', 'Kutai Timur', 'Kutai Kartanegara', 'Kutai Barat', 'Berau', 'Bontang']),
    TBT: new Set(['Tebing Tinggi', 'Medan', 'Deli Serdang', 'Serdang Bedagai', 'Labuhan Batu', 'Labuhan Batu Utara', 'Asahan', 'Kisaran', 'Pematang Siantar', 'Banda Aceh']),
    PKB: new Set(['Pekanbaru', 'Dumai', 'Duri', 'Siak', 'Pelalawan', 'Kampar', 'Padang']),
    SBY: new Set(['Surabaya', 'Sidoarjo', 'Gresik', 'Mojokerto', 'Pasuruan', 'Malang', 'Jember', 'Banyuwangi']),
    SMG: new Set(['Semarang', 'Demak', 'Kudus', 'Solo', 'Cilacap', 'Banyumas', 'Purwokerto']),
    FRP: new Set(['Timika', 'Merauke', 'Sorong', 'Jayapura']),
    SPT: new Set(['Sampit', 'Pangkalan Bun', 'Palangka Raya']),
    JKT: new Set(['Jakarta', 'Tangerang', 'Bekasi', 'Depok', 'Bogor', 'Bandung', 'Purwakarta', 'Subang', 'Cirebon', 'Karawang', 'Sukabumi', 'Cianjur', 'Honiara, Solomon Islands']),
  };

  const allowed = BRANCH_ALLOWED_LOCS[branch];
  for (const c of CITIES) {
    if (upper.includes(c.k)) {
      if (allowed && !allowed.has(c.loc)) continue;
      return { loc: c.loc, zone: c.zone };
    }
  }

  const hub = BRANCH_HUB_MAP[branch];
  if (hub) return { loc: hub.city, zone: hub.zone };
  return { loc: 'Palembang', zone: 'Zona Palembang' };
}

// Baca matrix template standar dari db_PLB.json.bak
let defaultMatrix = [];
try {
  const plbBak = JSON.parse(fs.readFileSync(path.join(dataDir, 'db_PLB.json.bak'), 'utf8'));
  if (Array.isArray(plbBak.serviceMatrix)) {
    defaultMatrix = plbBak.serviceMatrix;
  }
} catch (e) {
  console.warn('Gagal membaca db_PLB.json.bak, menggunakan matrix kosong:', e.message);
}

// Kumpulkan baris per cabang
const branchRows = {};
let totalValidRows = 0;

for (let i = 11; i < data.length; i++) {
  const r = data[i];
  const sn = String(r[24] || '').trim();
  if (!sn || sn.toLowerCase().includes('serial')) continue;
  totalValidRows++;

  const branch = assignBranch(r);
  if (!branchRows[branch]) branchRows[branch] = [];
  branchRows[branch].push(r);
}

console.log('Total valid unit rows:', totalValidRows);
console.log('Breakdown per branch:');
for (const b of Object.keys(branchRows).sort()) {
  console.log(`  - ${b}: ${branchRows[b].length} units`);
}

// Proses pembuatan database tiap cabang
const now = new Date().toISOString();

for (const [branch, rows] of Object.entries(branchRows)) {
  const targetDbPath = path.join(dataDir, `db_${branch}.json`);
  const targetBakPath = path.join(dataDir, `db_${branch}.json.bak`);

  // Baca database lama jika ada (untuk pertahankan mekanik, moms, custom contact)
  let existingDb = null;
  if (fs.existsSync(targetDbPath)) {
    try {
      existingDb = JSON.parse(fs.readFileSync(targetDbPath, 'utf8'));
    } catch { /* ignore */ }
  } else if (fs.existsSync(targetBakPath)) {
    try {
      existingDb = JSON.parse(fs.readFileSync(targetBakPath, 'utf8'));
    } catch { /* ignore */ }
  }

  const custMap = new Map();
  const existingCustByName = new Map();
  if (existingDb && Array.isArray(existingDb.customers)) {
    existingDb.customers.forEach((c) => existingCustByName.set(c.name.trim().toLowerCase(), c));
  }

  const existingUnitBySerial = new Map();
  if (existingDb && Array.isArray(existingDb.units)) {
    existingDb.units.forEach((u) => existingUnitBySerial.set(u.serial.trim().toUpperCase(), u));
  }

  const units = [];
  const servicePlans = [];

  let custIndex = 1;
  const getCustomerId = (cName, loc, zone) => {
    const key = cName.trim().toLowerCase();
    if (custMap.has(key)) return custMap.get(key).id;
    const prev = existingCustByName.get(key);
    const id = prev ? prev.id : `c_${branch.toLowerCase()}_${custIndex++}`;
    const code = cName.split(/\s+/).slice(0, 3).map((w) => w[0]).join('').toUpperCase() || 'CUST';
    const cObj = {
      id,
      code,
      name: cName,
      branch,
      location: loc,
      areaZone: zone,
      contact: prev?.contact || '',
      phone: prev?.phone || '',
    };
    custMap.set(key, cObj);
    return id;
  };

  let planIndex = 1;

  for (const r of rows) {
    const sn = String(r[24] || '').trim();
    const rawModel = String(r[17] || r[19] || 'Unit').trim();
    const model = cleanModel(rawModel);
    const custName = String(r[9] || 'Customer Umum').trim() || 'Customer Umum';
    const { loc, zone } = resolveLocation(r, branch);
    const custId = getCustomerId(custName, loc, zone);

    const invoiceDate = excelDate(r[2]);
    const deliveryDate = excelDate(r[5]) || invoiceDate || excelDate(r[6]) || '2023-01-01';
    const warrantyEnd = excelDate(r[23]) || '';
    const equipment = String(r[20] || '').trim();
    const equipmentStatus = String(r[21] || '').trim();
    const productFamily = inferProductFamily(model, sn);

    // Hitung HM tertinggi dari PS1, PS2, PS3
    const hm1 = Number(r[31]) || 0;
    const hm2 = Number(r[38]) || 0;
    const hm3 = Number(r[45]) || 0;
    let maxHm = Math.max(hm1, hm2, hm3);
    let hmDate = deliveryDate;
    if (hm3 > 0 && excelDate(r[44])) hmDate = excelDate(r[44]);
    else if (hm2 > 0 && excelDate(r[37])) hmDate = excelDate(r[37]);
    else if (hm1 > 0 && excelDate(r[30])) hmDate = excelDate(r[30]);

    const prevUnit = existingUnitBySerial.get(sn.toUpperCase());
    if (prevUnit && prevUnit.hm > maxHm) {
      maxHm = prevUnit.hm;
      if (prevUnit.hmUpdatedAt) hmDate = prevUnit.hmUpdatedAt;
    }

    const unitId = prevUnit ? prevUnit.id : `u_${branch.toLowerCase()}_${sn.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;

    const unit = {
      id: unitId,
      customerId: custId,
      model,
      serial: sn,
      productFamily,
      deliveryDate,
      warrantyEndDate: warrantyEnd || undefined,
      hm: maxHm,
      hmUpdatedAt: hmDate,
      location: loc,
      areaZone: zone,
      branch,
      equipment: equipment || undefined,
      equipmentStatus: equipmentStatus || undefined,
      importedFrom: 'excel',
    };
    units.push(unit);

    // Service Plans
    // 1. FGC
    const tecoFgc = excelDate(r[25]);
    const fgcPicaDone = String(r[53] || '').trim().toLowerCase() === 'done';
    const fgcDone = !!tecoFgc || fgcPicaDone || (deliveryDate && deliveryDate < '2026-03-01');
    const fgcPlanDate = deliveryDate;
    servicePlans.push({
      id: `p_${branch.toLowerCase()}_${planIndex++}`,
      unitId,
      job: 'FGC',
      basis: 'time',
      basisLabel: 'FGC Delivery',
      baseDate: deliveryDate,
      plannedDate: fgcPlanDate,
      location: loc,
      areaZone: zone,
      branch,
      partStatus: 'ready',
      status: fgcDone ? 'done' : 'planned',
      currentHm: 0,
      workOrderNo: equipment ? `WO-FGC-${sn}` : undefined,
      importedFrom: 'excel',
      createdAt: now,
      updatedAt: now,
    });

    // 2. PS1
    const ps1PlanDate = excelDate(r[29]) || addMonths(deliveryDate, 1);
    const ps1CompDate = excelDate(r[30]);
    const ps1Wo = String(r[32] || '').trim();
    const ps1WoStatus = String(r[33] || '').trim().toUpperCase();
    const ps1Done = ps1WoStatus === 'TECO' || !!ps1CompDate;
    servicePlans.push({
      id: `p_${branch.toLowerCase()}_${planIndex++}`,
      unitId,
      job: 'PS1',
      basis: 'time',
      basisLabel: 'PS1',
      baseDate: deliveryDate,
      plannedDate: (ps1Done && ps1CompDate) ? ps1CompDate : ps1PlanDate,
      location: loc,
      areaZone: zone,
      branch,
      partStatus: 'ready',
      status: ps1Done ? 'done' : 'planned',
      currentHm: hm1 || undefined,
      workOrderNo: ps1Wo || undefined,
      importedFrom: 'excel',
      createdAt: now,
      updatedAt: now,
    });

    // 3. PS2
    const ps2PlanDate = excelDate(r[36]) || addMonths(deliveryDate, 3);
    const ps2CompDate = excelDate(r[37]);
    const ps2Wo = String(r[39] || '').trim();
    const ps2WoStatus = String(r[40] || '').trim().toUpperCase();
    const ps2Done = ps2WoStatus === 'TECO' || !!ps2CompDate;
    servicePlans.push({
      id: `p_${branch.toLowerCase()}_${planIndex++}`,
      unitId,
      job: 'PS2',
      basis: 'time',
      basisLabel: 'PS2',
      baseDate: deliveryDate,
      plannedDate: (ps2Done && ps2CompDate) ? ps2CompDate : ps2PlanDate,
      location: loc,
      areaZone: zone,
      branch,
      partStatus: 'ready',
      status: ps2Done ? 'done' : 'planned',
      currentHm: hm2 || undefined,
      workOrderNo: ps2Wo || undefined,
      importedFrom: 'excel',
      createdAt: now,
      updatedAt: now,
    });

    // 4. PS3
    const ps3PlanDate = excelDate(r[43]) || addMonths(deliveryDate, 6);
    const ps3CompDate = excelDate(r[44]);
    const ps3Wo = String(r[46] || '').trim();
    const ps3WoStatus = String(r[47] || '').trim().toUpperCase();
    const ps3Done = ps3WoStatus === 'TECO' || !!ps3CompDate;
    servicePlans.push({
      id: `p_${branch.toLowerCase()}_${planIndex++}`,
      unitId,
      job: 'PS3',
      basis: 'time',
      basisLabel: 'PS3',
      baseDate: deliveryDate,
      plannedDate: (ps3Done && ps3CompDate) ? ps3CompDate : ps3PlanDate,
      location: loc,
      areaZone: zone,
      branch,
      partStatus: 'ready',
      status: ps3Done ? 'done' : 'planned',
      currentHm: hm3 || undefined,
      workOrderNo: ps3Wo || undefined,
      importedFrom: 'excel',
      createdAt: now,
      updatedAt: now,
    });
  }

  const customers = Array.from(custMap.values());

  const newDb = {
    version: 1,
    seededAt: existingDb?.seededAt || now,
    updatedAt: now,
    editorPin: existingDb?.editorPin || '1993',
    units,
    customers,
    servicePlans,
    mechanics: existingDb?.mechanics || [],
    serviceMatrix: (existingDb?.serviceMatrix && existingDb.serviceMatrix.length > 0) ? existingDb.serviceMatrix : defaultMatrix,
    materials: existingDb?.materials || [],
    moms: existingDb?.moms || [],
    momActions: existingDb?.momActions || [],
    partRequirements: existingDb?.partRequirements || [],
    pendingParts: existingDb?.pendingParts || [],
    serviceExecutions: existingDb?.serviceExecutions || [],
  };

  fs.writeFileSync(targetDbPath, JSON.stringify(newDb, null, 2), 'utf8');
  fs.writeFileSync(targetBakPath, JSON.stringify(newDb, null, 2), 'utf8');
  console.log(`[OK] ${branch}: ${units.length} units, ${customers.length} custs, ${servicePlans.length} plans written to ${path.basename(targetDbPath)}`);
}

console.log('Semua cabang berhasil disinkronkan!');
