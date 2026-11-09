// GENERATED oleh scripts/build-seed.ts — jangan edit manual.
// Data: matriks part (Revis_Matrix_Parts...) + PLB Performance Monitoring FGC & PS (Sheet Pending)

export interface SeedMatrixRow {
  unitModel: string
  material: string
  itc?: string
  description: string
  qty: number
  uom?: string
  intervals: number[]
  support?: string
  remarks?: string
}

export interface SeedMatrixFamily {
  family: string
  intervals: number[]
  months: number[]
  labels: string[]
  rows: SeedMatrixRow[]
}
export interface SeedCustomer { id: string; name: string; code: string }
export interface SeedUnit { id: string; customerName: string; model: string; serial: string; delivery: string; location?: string; warrantyEnd?: string }
export interface SeedPlan { id: string; serial: string; model: string; customerName: string; ps: string; planDate: string; woStatus?: string }

export const MATRIX_FAMILIES: SeedMatrixFamily[] = [
 {
  "family": "Komatsu Forklift",
  "intervals": [
   200,
   600,
   1200
  ],
  "months": [
   1,
   3,
   6
  ],
  "labels": [
   "PS1 (200H)",
   "PS2 (600H)",
   "PS3 (1200H)"
  ],
  "rows": [
   {
    "unitModel": "FD25C-17",
    "material": "YM129150-35153",
    "description": "OIL FILTER..",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     200,
     600,
     1200
    ],
    "support": "PS1 Support By Bina Pertiwi"
   },
   {
    "unitModel": "FD25C-17",
    "material": "YM129917-55850",
    "description": "FUEL FILTER..",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     600,
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD25C-17",
    "material": "YM129052-55630",
    "description": "PRE-FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD25C-17",
    "material": "3EB-02-63210",
    "description": "ELEMENT ASSY",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD25C-17",
    "material": "3EB-66-11711",
    "description": "HYD.OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD25T-17",
    "material": "YM129150-35153",
    "description": "OIL FILTER..",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     200,
     600,
     1200
    ],
    "support": "PS1 Support By Bina Pertiwi"
   },
   {
    "unitModel": "FD25T-17",
    "material": "YM129917-55850",
    "description": "FUEL FILTER..",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     600,
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD25T-17",
    "material": "YM129052-55630",
    "description": "PRE-FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD25T-17",
    "material": "3EB-02-63210",
    "description": "ELEMENT ASSY",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD25T-17",
    "material": "3EB-66-11711",
    "description": "HYD.OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD25T-17",
    "material": "3EB-15-41510",
    "description": "TRANSMISI FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD30C-17",
    "material": "YM129150-35153",
    "description": "OIL FILTER..",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     200,
     600,
     1200
    ],
    "support": "PS1 Support By Bina Pertiwi"
   },
   {
    "unitModel": "FD30C-17",
    "material": "YM129917-55850",
    "description": "FUEL FILTER..",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     600,
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD30C-17",
    "material": "YM129052-55630",
    "description": "PRE-FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD30C-17",
    "material": "3EB-02-63210",
    "description": "ELEMENT ASSY",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD30C-17",
    "material": "3EB-66-11711",
    "description": "HYD.OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD30T-17",
    "material": "YM129150-35153",
    "description": "OIL FILTER..",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     200,
     600,
     1200
    ],
    "support": "PS1 Support By Bina Pertiwi"
   },
   {
    "unitModel": "FD30T-17",
    "material": "YM129917-55850",
    "description": "FUEL FILTER..",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     600,
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD30T-17",
    "material": "YM129052-55630",
    "description": "PRE-FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD30T-17",
    "material": "3EB-02-63210",
    "description": "ELEMENT ASSY",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD30T-17",
    "material": "3EB-66-11711",
    "description": "HYD.OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD30T-17",
    "material": "3EB-15-41510",
    "description": "TRANSMISI FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD35YT-10",
    "material": "600-211-2111",
    "description": "OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     200,
     600,
     1200
    ],
    "support": "PS1 Support By Bina Pertiwi"
   },
   {
    "unitModel": "FD35YT-10",
    "material": "600-311-2110",
    "description": "FUEL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     600,
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD35YT-10",
    "material": "3EC-02-42230",
    "description": "AIR CLEANER, INNER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD35YT-10",
    "material": "3EC-02-42240",
    "description": "AIR CLEANER, OUTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD35YT-10",
    "material": "3EC-66-54170",
    "description": "HYDRAULIC FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD35YT-10",
    "material": "3EB-15-51600",
    "description": "TRANS. FILTER",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer",
    "remarks": "Strainer & Line filter"
   },
   {
    "unitModel": "FD35AT-17",
    "material": "YM129150-35153",
    "description": "OIL FILTER..",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     200,
     600,
     1200
    ],
    "support": "PS1 Support By Bina Pertiwi"
   },
   {
    "unitModel": "FD35AT-17",
    "material": "YM129917-55850",
    "description": "FUEL FILTER..",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     600,
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD35AT-17",
    "material": "YM129052-55630",
    "description": "PRE-FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD35AT-17",
    "material": "3EB-02-63210",
    "description": "ELEMENT ASSY",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD35AT-17",
    "material": "3EB-66-11711",
    "description": "HYD.OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD35AT-17",
    "material": "3EB-15-41510",
    "description": "TRANSMISI FILTER",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer",
    "remarks": "Strainer & Line filter"
   },
   {
    "unitModel": "FD50AYT-10",
    "material": "600-211-2111",
    "description": "OIL FILTER ASSY",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     200,
     600,
     1200
    ],
    "support": "PS1 Support By Bina Pertiwi"
   },
   {
    "unitModel": "FD50AYT-10",
    "material": "600-311-2110",
    "description": "FUEL FILTER..",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     600,
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD50AYT-10",
    "material": "3EC-02-42230",
    "description": "ELEMENT ASS'Y,INNER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer",
    "remarks": "1 in hm 2000"
   },
   {
    "unitModel": "FD50AYT-10",
    "material": "3EC-02-55110",
    "description": "ELEMENT ASS'Y,OUTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer",
    "remarks": "1 in hm 2000"
   },
   {
    "unitModel": "FD50AYT-10",
    "material": "30C-13-11520",
    "description": "FILTER ASSY",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer",
    "remarks": "1 in hm 4800"
   },
   {
    "unitModel": "FD50AYT-10",
    "material": "3EC-66-54170",
    "description": "FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer",
    "remarks": "1 in hm 4800"
   },
   {
    "unitModel": "FD70-10",
    "material": "600-211-2110",
    "description": "OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     200,
     600,
     1200
    ],
    "support": "PS1 Support By Bina Pertiwi"
   },
   {
    "unitModel": "FD70-10",
    "material": "600-319-3530",
    "description": "FUEL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     600,
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD70-10",
    "material": "3EC-02-42230",
    "description": "Element Assy Inner",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer",
    "remarks": "1 in hm 2000"
   },
   {
    "unitModel": "FD70-10",
    "material": "3EC-02-42240",
    "description": "Element Assy outer",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer",
    "remarks": "1 in hm 2000"
   },
   {
    "unitModel": "FD70-10",
    "material": "3ED-66-42411",
    "description": "HYDRAULIC FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD70-10",
    "material": "3EA-15-11610",
    "description": "TRANS. FILTER",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer",
    "remarks": "Strainer & Line filter"
   },
   {
    "unitModel": "FD100-8",
    "material": "6736-51-5142",
    "description": "OIL FILTER, MAIN",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     200,
     600,
     1200
    ],
    "support": "PS1 Support By Bina Pertiwi"
   },
   {
    "unitModel": "FD100-8",
    "material": "6754-71-6120",
    "description": "FUEL FILTER EXTRA",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     600,
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD100-8",
    "material": "600-311-3800",
    "description": "FUEL FILTER ASSY",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     600,
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD100-8",
    "material": "3FE-02-45910",
    "description": "AIR CLEANER, OUTER ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD100-8",
    "material": "3FE-02-45950",
    "description": "AIR CLEANER, INNER ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD100-8",
    "material": "3EB-K6-02010",
    "description": "RETURN HYDRAULIC FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [],
    "support": "PS2-PS3 Provide By Customer",
    "remarks": "Cleaning only"
   },
   {
    "unitModel": "FD100-8",
    "material": "3FE-66-31530",
    "description": "HYDRAULIC FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FD100-8",
    "material": "714-07-28712",
    "description": "TRANSMISSI FILTER",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer",
    "remarks": "Strainer & Line filter"
   },
   {
    "unitModel": "FG25T-17",
    "material": "NJ15208-01B0B",
    "description": "OIL FILTER ASSY",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     200,
     600,
     1200
    ],
    "support": "PS1 Support By Bina Pertiwi"
   },
   {
    "unitModel": "FG25T-17",
    "material": "NJ16404-78225",
    "description": "FUEL FILTER..",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     600,
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FG25T-17",
    "material": "3EB-02-38730",
    "description": "AIR CLEANER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FG25T-17",
    "material": "3EB-02-63210",
    "description": "ELEMENT ASSY",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FG25T-17",
    "material": "3EB-K6-01010",
    "description": "STRAINER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer",
    "remarks": "1 in hm 3000"
   },
   {
    "unitModel": "FG30T-17",
    "material": "NJ15208-01B0B",
    "description": "OIL FILTER ASSY",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     200,
     600,
     1200
    ],
    "support": "PS1 Support By Bina Pertiwi"
   },
   {
    "unitModel": "FG30T-17",
    "material": "NJ16404-78225",
    "description": "FUEL FILTER..",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     600,
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FG30T-17",
    "material": "3EB-02-63210",
    "description": "AIR CLEANER",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     600,
     1200
    ],
    "support": "PS2-PS3 Provide By Customer",
    "remarks": "Inner & Outer"
   },
   {
    "unitModel": "FG30T-17",
    "material": "3EB-K6-02010",
    "description": "FILTER ASSY",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "FG30T-17",
    "material": "3EB-K6-01010",
    "description": "STRAINER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ],
    "support": "PS2-PS3 Provide By Customer",
    "remarks": "1 in hm 3000"
   },
   {
    "unitModel": "FB15-12",
    "material": "3BA-66-51190",
    "description": "FILTER ASSY",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FB15RL-15",
    "material": "34A-66-11141",
    "description": "STRAINER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FB15RL-15",
    "material": "3EB-66-11711",
    "description": "FILTER ASSY",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FB18-12",
    "material": "3BA-66-51190",
    "description": "FILTER ASSY",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FB18-12",
    "material": "3EA-66-33560",
    "description": "STRAINER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FB18-12",
    "material": "37B-1PB-4080",
    "description": "BREATHER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FB18RL-15",
    "material": "34A-66-11141",
    "description": "STRAINER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FB18RL-15",
    "material": "3EB-66-11711",
    "description": "FILTER ASSY",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FB18RL-15",
    "material": "3LA-66-31731",
    "description": "BREATHER",
    "qty": 1,
    "uom": "PC",
    "intervals": [],
    "remarks": "1 in hm 3000"
   },
   {
    "unitModel": "FB20A-12",
    "material": "3BA-66-51190",
    "description": "FILTER ASSY",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FB20A-12",
    "material": "3EA-66-33560",
    "description": "STRAINER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FB20A-12",
    "material": "37B-1PB-4080",
    "description": "BREATHER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FB20RL-4",
    "material": "34A-66-11141",
    "description": "STRAINER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FB20RL-4",
    "material": "3EB-66-11711",
    "description": "FILTER ASS'Y",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FB25-12",
    "material": "3EB-K6-02010",
    "description": "FILTER ASS'Y",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FB25-12",
    "material": "3EB-K6-01010",
    "description": "STRAINER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FB25EX-11",
    "material": "3BA-66-51190",
    "description": "FILTER ASS'Y",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FB25EX-11",
    "material": "3EB-K6-01010",
    "description": "STRAINER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FB30-12",
    "material": "3EB-K6-02010",
    "description": "FILTER ASS'Y",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FB30-12",
    "material": "3EB-K6-01010",
    "description": "STRAINER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FB30-12",
    "material": "37B-1PB-4080",
    "description": "BREATHER",
    "qty": 1,
    "uom": "PC",
    "intervals": [],
    "remarks": "1 in hm 3000"
   },
   {
    "unitModel": "FH40-1",
    "material": "3EC-02-63680",
    "description": "AIR CLEANER, OUTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FH40-1",
    "material": "600-211-2111",
    "description": "ENG OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     600,
     1200
    ]
   },
   {
    "unitModel": "FH40-1",
    "material": "600-319-3830",
    "description": "FUEL PRE FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     600,
     1200
    ]
   },
   {
    "unitModel": "FH40-1",
    "material": "600-319-3870",
    "description": "FUEL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FH40-1",
    "material": "418-18-34160",
    "description": "HST OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FH40-1",
    "material": "3EC-66-64170",
    "description": "ELEMENT RETURN HYD",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FH40-1",
    "material": "3ED-66-11110",
    "description": "STRAINER OIL HYD TANK",
    "qty": 1,
    "uom": "PC",
    "intervals": [],
    "remarks": "1 in hm 5000"
   },
   {
    "unitModel": "FH40-1",
    "material": "3EB-15-51600",
    "description": "TRANS. FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FH40-1",
    "material": "22U-04-21260",
    "description": "WATER SEPARATOR",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     600,
     1200
    ]
   },
   {
    "unitModel": "FH50-1",
    "material": "3EC-02-63680",
    "description": "AIR CLEANER, OUTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FH50-1",
    "material": "600-211-2111",
    "description": "ENG OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     600,
     1200
    ]
   },
   {
    "unitModel": "FH50-1",
    "material": "600-319-3830",
    "description": "FUEL PRE FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     600,
     1200
    ]
   },
   {
    "unitModel": "FH50-1",
    "material": "600-319-3870",
    "description": "FUEL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FH50-1",
    "material": "418-18-34160",
    "description": "HST OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FH50-1",
    "material": "3EC-66-64170",
    "description": "ELEMENT RETURN HYD",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FH50-1",
    "material": "3ED-66-11110",
    "description": "STRAINER OIL HYD TANK",
    "qty": 1,
    "uom": "PC",
    "intervals": [],
    "remarks": "1 in hm 5000"
   },
   {
    "unitModel": "FH50-1",
    "material": "3EB-15-51600",
    "description": "TRANS. FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1200
    ]
   },
   {
    "unitModel": "FH50-1",
    "material": "22U-04-21260",
    "description": "WATER SEPARATOR",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     600,
     1200
    ]
   }
  ]
 },
 {
  "family": "Kubota",
  "intervals": [
   50,
   200,
   400,
   800,
   1000,
   2000
  ],
  "months": [
   1,
   3,
   6,
   12,
   15,
   24
  ],
  "labels": [
   "Initial = PS1 (50H)",
   "PS2 (200H)",
   "PS3 (400H)",
   "PS4 (800H)",
   "PS5 (1000H)",
   "PS6 (2000H)"
  ],
  "rows": [
   {
    "unitModel": "B2420",
    "material": "W52SP-30037",
    "description": "KUBOTA ENGINE OIL (5 L)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Engine Oil 3,1 L"
   },
   {
    "unitModel": "B2420",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Axle (front) 3,2 L"
   },
   {
    "unitModel": "B2420",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Transmission 14 L"
   },
   {
    "unitModel": "B2420",
    "material": "HH150-32094",
    "description": "CARTRIDGE,OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Oil filter per 200 Hm Ganti/Initial 50 Jam Diganti"
   },
   {
    "unitModel": "B2420",
    "material": "HH670-37710",
    "itc": "HH670-37712",
    "description": "FILTER (HYDRAULIC)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     400,
     800,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Hydraulic Oil Filter per 400 Hm/Initial 50 Jam Diganti"
   },
   {
    "unitModel": "B2420",
    "material": "6A320-59930",
    "itc": "W9501-11010B",
    "description": "ASSY.CARTRIDGE (FUEL)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Fuel Filter per 400 Hm"
   },
   {
    "unitModel": "B2420",
    "material": "32721-58242",
    "itc": "W9501-11031",
    "description": "ASSY ELEMENT,INNER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "B2420",
    "material": "6C060-99410",
    "itc": "6A100-82630",
    "description": "ASSY ELEMENT,OUTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "B2420",
    "material": "W52SP-30038",
    "description": "KUBOTA COOLANT (4 L)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Coolant 3.9 L"
   },
   {
    "unitModel": "B2440",
    "material": "W52SP-30037",
    "description": "KUBOTA ENGINE OIL (5 L)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Engine Oil 3,1 L"
   },
   {
    "unitModel": "B2440",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Axle (front) 3,2 L"
   },
   {
    "unitModel": "B2440",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Transmission 14 L"
   },
   {
    "unitModel": "B2440",
    "material": "HH150-32094",
    "description": "CARTRIDGE,OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Oil filter per 200 Hm Ganti/Initial 50 Jam Diganti"
   },
   {
    "unitModel": "B2440",
    "material": "HH670-37710",
    "itc": "HH670-37712",
    "description": "FILTER (HYDRAULIC)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     400,
     800,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Hydraulic Oil Filter per 400 Hm/Initial 50 Jam Diganti"
   },
   {
    "unitModel": "B2440",
    "material": "6A320-59930",
    "itc": "W9501-11010B",
    "description": "ASSY.CARTRIDGE (FUEL)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Fuel Filter per 400 Hm"
   },
   {
    "unitModel": "B2440",
    "material": "32721-58242",
    "itc": "W9501-11031",
    "description": "ASSY ELEMENT,INNER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "B2440",
    "material": "6C060-99410",
    "itc": "6A100-82630",
    "description": "ASSY ELEMENT,OUTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "B2440",
    "material": "W52SP-30038",
    "description": "KUBOTA COOLANT (4 L)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Coolant 3.9 L"
   },
   {
    "unitModel": "L3608",
    "material": "W52SP-30037",
    "description": "KUBOTA ENGINE OIL (5 L)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Engine Oil 5,7 L"
   },
   {
    "unitModel": "L3608",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Axle (front) 5,5 L"
   },
   {
    "unitModel": "L3608",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Transmission 28,5 L"
   },
   {
    "unitModel": "L3608",
    "material": "HH164-32430",
    "description": "CARTRIDGE,OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Oil filter per 200 Hm Ganti/Initial 50 Jam Diganti"
   },
   {
    "unitModel": "L3608",
    "material": "TC422-82620",
    "itc": "W9501-35000B",
    "description": "ASSY FILTER (HYDRAULIC)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     400,
     800,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Hydraulic Oil Filter per 400 Hm/Initial 50 Jam Diganti"
   },
   {
    "unitModel": "L3608",
    "material": "TC422-43012",
    "itc": "W9501-B1001",
    "description": "ASSY.CARTRIDGE (FUEL)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Fuel Filter per 400 Hm"
   },
   {
    "unitModel": "L3608",
    "material": "1G311-43570",
    "description": "O RING,FILTER (FUEL)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "L3608",
    "material": "TA040-93220",
    "itc": "W9501-31090B",
    "description": "ASSY ELEMENT,INNER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "L3608",
    "material": "TA040-93230",
    "itc": "W9501-31080B",
    "description": "ASSY ELEMENT,OUTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "L3608",
    "material": "W52SP-30038",
    "description": "KUBOTA COOLANT (4 L)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Collant 6 L"
   },
   {
    "unitModel": "L3218",
    "material": "W52SP-30037",
    "description": "KUBOTA ENGINE OIL (5 L)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Engine Oil 5,7 L"
   },
   {
    "unitModel": "L3218",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Axle (front) 5,5 L"
   },
   {
    "unitModel": "L3218",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Transmission 28,5 L"
   },
   {
    "unitModel": "L3218",
    "material": "HH164-32430",
    "description": "CARTRIDGE,OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Oil filter per 200 Hm Ganti/Initial 50 Jam Diganti"
   },
   {
    "unitModel": "L3218",
    "material": "TC422-82620",
    "itc": "W9501-35000B",
    "description": "ASSY FILTER (HYDRAULIC)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     400,
     800,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Hydraulic Oil Filter per 400 Hm"
   },
   {
    "unitModel": "L3218",
    "material": "TC422-43012",
    "itc": "W9501-B1001",
    "description": "ASSY.CARTRIDGE (FUEL)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Fuel Filter per 400 Hm"
   },
   {
    "unitModel": "L3218",
    "material": "1G311-43570",
    "description": "O RING,FILTER (FUEL)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "L3218",
    "material": "TA040-93220",
    "itc": "W9501-31090B",
    "description": "ASSY ELEMENT,INNER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "L3218",
    "material": "TA040-93230",
    "itc": "W9501-31080B",
    "description": "ASSY ELEMENT,OUTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "L3218",
    "material": "W52SP-30038",
    "description": "KUBOTA COOLANT (4 L)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Collant 6 L"
   },
   {
    "unitModel": "L3800",
    "material": "W52SP-30037",
    "description": "KUBOTA ENGINE OIL (5 L)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Engine Oil 7,1 L"
   },
   {
    "unitModel": "L3800",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Axle (front) 4,5 L"
   },
   {
    "unitModel": "L3800",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Trnasmission 27,5 L"
   },
   {
    "unitModel": "L3800",
    "material": "HH164-32430",
    "description": "CARTRIDGE,OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Oil filter per 200 Hm Ganti/Initial 50 Jam Diganti"
   },
   {
    "unitModel": "L3800",
    "material": "HH3A0-82623",
    "description": "ASSY FILTER (HYDRAULIC)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     400,
     800,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Hydraulic Oil Filter per 400 Hm/Initial 50 Jam Diganti"
   },
   {
    "unitModel": "L3800",
    "material": "6A320-59930",
    "itc": "W9501-11010B",
    "description": "ASSY.CARTRIDGE (FUEL)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Fuel Filter per 400 Hm"
   },
   {
    "unitModel": "L3800",
    "material": "6A320-59940",
    "description": "O RING,FILTER (FUEL)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "L3800",
    "material": "TA040-93220",
    "itc": "W9501-31090B",
    "description": "ASSY ELEMENT,INNER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "L3800",
    "material": "TA040-93230",
    "itc": "W9501-31080B",
    "description": "ASSY ELEMENT,OUTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "L3800",
    "material": "W52SP-30038",
    "description": "KUBOTA COOLANT (4 L)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Collant 6 L"
   },
   {
    "unitModel": "L4018",
    "material": "W52SP-30037",
    "description": "KUBOTA ENGINE OIL (5 L)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Engine Oil 5,7 L"
   },
   {
    "unitModel": "L4018",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Axle (front) 5,5 L"
   },
   {
    "unitModel": "L4018",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Trnasmission 28,5 L"
   },
   {
    "unitModel": "L4018",
    "material": "HH164-32430",
    "description": "CARTRIDGE,OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Oil filter per 200 Hm Ganti/Initial 50 Jam Diganti"
   },
   {
    "unitModel": "L4018",
    "material": "TC422-82620",
    "itc": "W9501-35000B",
    "description": "ASSY FILTER (HYDRAULIC)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Hydraulic Oil Filter per 400 Hm"
   },
   {
    "unitModel": "L4018",
    "material": "TC422-43012",
    "itc": "W9501-B1001",
    "description": "ASSY.CARTRIDGE (FUEL)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Fuel Filter per 400 Hm"
   },
   {
    "unitModel": "L4018",
    "material": "1G311-43570",
    "description": "O RING,FILTER (FUEL)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "L4018",
    "material": "TA040-93220",
    "itc": "W9501-31090B",
    "description": "ASSY ELEMENT,INNER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "L4018",
    "material": "TA040-93230",
    "itc": "W9501-31080B",
    "description": "ASSY ELEMENT,OUTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "L4018",
    "material": "W52SP-30038",
    "description": "KUBOTA COOLANT (4 L)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Collant 6 L"
   },
   {
    "unitModel": "L4400",
    "material": "W52SP-30037",
    "description": "KUBOTA ENGINE OIL (5 L)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Engine Oil 7,6 L"
   },
   {
    "unitModel": "L4400",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Front Axle 6,5 L"
   },
   {
    "unitModel": "L4400",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 3,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Trnasmission 40 L"
   },
   {
    "unitModel": "L4400",
    "material": "HH164-32430",
    "description": "CARTRIDGE,OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Oil filter per 200 Hm Ganti/Initial 50 Jam Diganti"
   },
   {
    "unitModel": "L4400",
    "material": "HHTA0-37710",
    "itc": "W9501-45101",
    "description": "ASSY FILTER (HYDRAULIC)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     400,
     800,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Hydraulic Oil Filter per 400 Hm/Initial 50 Jam Diganti"
   },
   {
    "unitModel": "L4400",
    "material": "15521-43160",
    "itc": "W9501-51010B",
    "description": "ASSY.CARTRIDGE (FUEL)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Fuel Filter per 400 Hm"
   },
   {
    "unitModel": "L4400",
    "material": "TA040-93220",
    "itc": "W9501-31090B",
    "description": "ASSY ELEMENT,INNER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "L4400",
    "material": "TA040-93230",
    "itc": "W9501-31080B",
    "description": "ASSY ELEMENT,OUTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "L4400",
    "material": "W52SP-30038",
    "description": "KUBOTA COOLANT (4 L)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Collant 6,5 L"
   },
   {
    "unitModel": "L5018",
    "material": "W52SP-30037",
    "description": "KUBOTA ENGINE OIL (5 L)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Engine Oil 7,6 L"
   },
   {
    "unitModel": "L5018",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Axle (front) 6,5 L"
   },
   {
    "unitModel": "L5018",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Transmission 40 L"
   },
   {
    "unitModel": "L5018",
    "material": "HH164-32430",
    "description": "CARTRIDGE,OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Oil filter per 200 Hm Ganti/Initial 50 Jam Diganti"
   },
   {
    "unitModel": "L5018",
    "material": "TC403-37700",
    "itc": "W9501-45101",
    "description": "ASSY FILTER (HYDRAULIC)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Hydraulic Oil Filter per 400 Hm"
   },
   {
    "unitModel": "L5018",
    "material": "TC422-43012",
    "itc": "W9501-B1001",
    "description": "ASSY.CARTRIDGE (FUEL)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Fuel Filter per 400 Hm"
   },
   {
    "unitModel": "L5018",
    "material": "R2401-42280",
    "itc": "W9501-51030B",
    "description": "ASSY ELEMENT,INNER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "L5018",
    "material": "R1401-42270",
    "itc": "W9501-51020B",
    "description": "ASSY ELEMENT,OUTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "L5018",
    "material": "W52SP-30038",
    "description": "KUBOTA COOLANT (4 L)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Collant 6,5 L"
   },
   {
    "unitModel": "MX5100",
    "material": "W52SP-30037",
    "description": "KUBOTA ENGINE OIL (5 L)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Engine Oil 8 L"
   },
   {
    "unitModel": "MX5100",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Front Axle 8,5 L"
   },
   {
    "unitModel": "MX5100",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 3,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Transmission 44 L"
   },
   {
    "unitModel": "MX5100",
    "material": "HH164-32430",
    "description": "CARTRIDGE,OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Oil filter per 200 Hm Ganti/Initial 50 Jam Diganti"
   },
   {
    "unitModel": "MX5100",
    "material": "HHTA0-37710",
    "itc": "W9501-45101",
    "description": "ASSY FILTER (HYDRAULIC)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     400,
     800,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Hydraulic Oil Filter per 400 Hm/Initial 50 Jam Diganti"
   },
   {
    "unitModel": "MX5100",
    "material": "15521-43160",
    "itc": "W9501-51010B",
    "description": "ASSY.CARTRIDGE (FUEL)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Fuel Filter per 400 Hm"
   },
   {
    "unitModel": "MX5100",
    "material": "04811-50650",
    "description": "O RING,FILTER (FUEL)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "MX5100",
    "material": "R2401-42280",
    "itc": "W9501-51030B",
    "description": "ASSY ELEMENT,INNER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "MX5100",
    "material": "R1401-42270",
    "itc": "W9501-51020B",
    "description": "ASSY ELEMENT,OUTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "MX5100",
    "material": "W52SP-30038",
    "description": "KUBOTA COOLANT (4 L)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Coolant 7 L"
   },
   {
    "unitModel": "MU5702",
    "material": "W52SP-30037",
    "description": "KUBOTA ENGINE OIL (5 L)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Engine Oil 8 L"
   },
   {
    "unitModel": "MU5702",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Front Axle 13 L"
   },
   {
    "unitModel": "MU5702",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 4,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Transmission 46 L"
   },
   {
    "unitModel": "MU5702",
    "material": "HH164-32430",
    "description": "CARTRIDGE,OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Oil filter per 200 Hm Ganti/Initial 50 Jam Diganti"
   },
   {
    "unitModel": "MU5702",
    "material": "HHTA0-37710",
    "itc": "W9501-45101",
    "description": "ASSY FILTER (HYDRAULIC)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Hydraulic Oil Filter per 400 Hm/Initial 50 Jam Diganti"
   },
   {
    "unitModel": "MU5702",
    "material": "TC422-43012",
    "itc": "W9501-B1001",
    "description": "CARTRIDGE (FUEL)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     200,
     400,
     800,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Fuel Filter per 400 Hm"
   },
   {
    "unitModel": "MU5702",
    "material": "R2401-42280",
    "itc": "W9501-51030B",
    "description": "ASSY ELEMENT,INNER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "MU5702",
    "material": "R1401-42270",
    "itc": "W9501-51020B",
    "description": "ASSY ELEMENT,OUTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "MU5702",
    "material": "W52SP-30038",
    "description": "KUBOTA COOLANT (4 L)",
    "qty": 3,
    "uom": "PC",
    "intervals": [
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Coolant 9 L"
   },
   {
    "unitModel": "DC70",
    "material": "W52SP-30037",
    "description": "KUBOTA ENGINE OIL (5 L)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Engine Oil 9 L"
   },
   {
    "unitModel": "DC70",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Transmission 6,5 L, HST 0,14 L, Tresher 2,3 L"
   },
   {
    "unitModel": "DC70",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Hydraulic 18 L"
   },
   {
    "unitModel": "DC70",
    "material": "HH164-32430",
    "description": "CARTRIDGE,OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "PS1 by Principal, PS2-PS3 By Bina Pertiwi",
    "remarks": "Oil filter per 200 Hm Ganti/Initial 50 Jam Diganti"
   },
   {
    "unitModel": "DC70",
    "material": "HHTA0-59900",
    "description": "ASSY FILTER (HYDRAULIC)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     400,
     800,
     2000
    ],
    "support": "PS1 by Principal, PS2-PS3 By Bina Pertiwi",
    "remarks": "Hydraulic Oil Filter per 400 Hm/Initial 50 Jam Diganti"
   },
   {
    "unitModel": "DC70",
    "material": "TC422-43012",
    "itc": "W9501-B1001",
    "description": "ASSY.CARTRIDGE (FUEL)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "PS1 by Principal, PS2-PS3 By Bina Pertiwi",
    "remarks": "Fuel Filter per 200 Hm"
   },
   {
    "unitModel": "DC70",
    "material": "55231-26150",
    "itc": "W9503-41021",
    "description": "ASSY ELEMENT,INNER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "DC70",
    "material": "59700-26112",
    "itc": "W9503-41011",
    "description": "ASSY ELEMENT,OUTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "DC70",
    "material": "W52SP-30038",
    "description": "KUBOTA COOLANT (4 L)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Coolant 6 L"
   },
   {
    "unitModel": "DC93",
    "material": "W52SP-30037",
    "description": "KUBOTA ENGINE OIL (5 L)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Engine Oil 9 L"
   },
   {
    "unitModel": "DC93",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Transmission 6,5 L, HST 0,14 L, Tresher 2,3 L"
   },
   {
    "unitModel": "DC93",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Hydraulic 18 L"
   },
   {
    "unitModel": "DC93",
    "material": "HH1C0-32430",
    "description": "FILTER(CARTRIDGE,OIL)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "PS1 by Principal, PS2-PS3 By Bina Pertiwi",
    "remarks": "Oil filter per 200 Hm Ganti/Initial 50 Jam Diganti"
   },
   {
    "unitModel": "DC93",
    "material": "HH166-43560",
    "description": "FILTER(FUEL CARTRIDGE)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "PS1 by Principal, PS2-PS3 By Bina Pertiwi",
    "remarks": "Fuel Filter per 200 Hm"
   },
   {
    "unitModel": "DC93",
    "material": "HHTA0-59900",
    "description": "ASSY FILTER (HYDRAULIC)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     400,
     800,
     2000
    ],
    "support": "PS1 by Principal, PS2-PS3 By Bina Pertiwi",
    "remarks": "Hydraulic Oil Filter per 400 Hm/Initial 50 Jam Diganti"
   },
   {
    "unitModel": "DC93",
    "material": "5T057-25610",
    "description": "ELEMENT,FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "DC93",
    "material": "55231-26150",
    "itc": "W9503-41021",
    "description": "ELEMENT,INNER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "DC93",
    "material": "59700-26112",
    "itc": "W9503-41011",
    "description": "ASSY ELEMENT,A/C",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "DC93",
    "material": "W52SP-30038",
    "description": "KUBOTA COOLANT (4 L)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Coolant 6 L"
   },
   {
    "unitModel": "DC93",
    "material": "KUBOTA M-SERIES (PS: 50 - 250 - 500 - 750 - 1000 - 2000 HM)",
    "description": "KUBOTA M-SERIES (PS: 50 - 250 - 500 - 750 - 1000 - 2000 HM)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50
    ],
    "support": "Support",
    "remarks": "Remarks"
   },
   {
    "unitModel": "M108",
    "material": "W52SP-30037",
    "description": "KUBOTA ENGINE OIL (5 L)",
    "qty": 3,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Engine Oil 10,7 L"
   },
   {
    "unitModel": "M108",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Front Axle , Brake & Diff 10,8 L"
   },
   {
    "unitModel": "M108",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 4,
    "uom": "PC",
    "intervals": [
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Transmission 60 L"
   },
   {
    "unitModel": "M108",
    "material": "HH1C0-32430",
    "description": "CARTRIDGE,OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     400,
     1000,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Oil filter per 500 Hm Ganti/Initial 50 Jam Diganti"
   },
   {
    "unitModel": "M108",
    "material": "HHTA0-37710",
    "itc": "W9501-45101",
    "description": "ASSY FILTER (HYDRAULIC)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     400,
     1000,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Hydraulic Oil Filter per 600 Hm dst/Initial 50 Jam Diganti"
   },
   {
    "unitModel": "M108",
    "material": "HH166-43560",
    "description": "ASSY.CARTRIDGE (FUEL)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Fuel Filter per 400 Hm dst"
   },
   {
    "unitModel": "M108",
    "material": "1G311-43380",
    "description": "ELEMENT (SEPARATOR)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     1000,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Element Fuel Sparator per 500 Hm dst"
   },
   {
    "unitModel": "M108",
    "material": "55231-26150",
    "itc": "W9503-41021",
    "description": "ELEMENT,INNER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "M108",
    "material": "59700-26112",
    "itc": "W9503-41011",
    "description": "ASSY CLEANER,AIR O.B",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "M108",
    "material": "W52SP-30038",
    "description": "KUBOTA COOLANT (4 L)",
    "qty": 3,
    "uom": "PC",
    "intervals": [
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Coolant 10,7 L"
   },
   {
    "unitModel": "M6040",
    "material": "W52SP-30037",
    "description": "KUBOTA ENGINE OIL (5 L)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Engine Oil 7,2 L"
   },
   {
    "unitModel": "M6040",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Front Axle 8 L"
   },
   {
    "unitModel": "M6040",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 3,
    "uom": "PC",
    "intervals": [
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Transmission 40 L"
   },
   {
    "unitModel": "M6040",
    "material": "HH164-32430",
    "description": "CARTRIDGE,OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     400,
     1000,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Oil filter per 500 Hm Ganti/Initial 50 Jam Diganti"
   },
   {
    "unitModel": "M6040",
    "material": "HHTA0-37710",
    "itc": "W9501-45101",
    "description": "ASSY FILTER (HYDRAULIC)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     400,
     1000,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Hydraulic Oil Filter per 500 Hm"
   },
   {
    "unitModel": "M6040",
    "material": "15221-43170",
    "itc": "W9501-21010B",
    "description": "CARTRIDGE,FUEL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     1000,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Fuel Filter per 500 Hm"
   },
   {
    "unitModel": "M6040",
    "material": "3A111-19130",
    "itc": "W9501-D1061",
    "description": "ASSY ELEMENT,INNER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "M6040",
    "material": "59800-26110",
    "itc": "W9503-31031",
    "description": "ASSY ELEMENT,OUTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "M6040",
    "material": "W52SP-30038",
    "description": "KUBOTA COOLANT (4 L)",
    "qty": 3,
    "uom": "PC",
    "intervals": [
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Coolant 9 L"
   },
   {
    "unitModel": "M704K",
    "material": "W52SP-30037",
    "description": "KUBOTA ENGINE OIL (5 L)",
    "qty": 3,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Engine Oil 10,7 L"
   },
   {
    "unitModel": "M704K",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Front Axle & Diff 9 L"
   },
   {
    "unitModel": "M704K",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 4,
    "uom": "PC",
    "intervals": [
     800,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Transmission 57 L"
   },
   {
    "unitModel": "M704K",
    "material": "HH1C0-32430",
    "description": "CARTRIDGE,OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     400,
     1000,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Oil filter per 500 Hm Ganti/Initial 50 Jam Diganti"
   },
   {
    "unitModel": "M704K",
    "material": "HHTA0-37710",
    "itc": "W9501-45101",
    "description": "ASSY FILTER (HYDRAULIC)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     400,
     1000,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Hydraulic Oil Filter per 500 Hm"
   },
   {
    "unitModel": "M704K",
    "material": "HH166-43560",
    "description": "ASSY.CARTRIDGE (FUEL)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     1000,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Fuel Filter per 500 Hm"
   },
   {
    "unitModel": "M704K",
    "material": "55231-26150",
    "itc": "W9503-41021",
    "description": "ELEMENT,INNER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "M704K",
    "material": "59700-26112",
    "itc": "W9503-41011",
    "description": "ASSY CLEANER,AIR O.B",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "M704K",
    "material": "W52SP-30038",
    "description": "KUBOTA COOLANT (4 L)",
    "qty": 3,
    "uom": "PC",
    "intervals": [
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Coolant 10 L"
   },
   {
    "unitModel": "M704K",
    "material": "KUBOTA M9540 (OMM Standard: 50 - 300 - 600 - 900 - 1200 - 1800 HM)",
    "description": "KUBOTA M9540 (OMM Standard: 50 - 300 - 600 - 900 - 1200 - 1800 HM)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50
    ],
    "support": "Support",
    "remarks": "Remarks"
   },
   {
    "unitModel": "M9540",
    "material": "W52SP-30037",
    "description": "KUBOTA ENGINE OIL (5 L)",
    "qty": 3,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Oil Engine 10,7 L (with Filter)"
   },
   {
    "unitModel": "M9540",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     400,
     1000,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Front Axle & Diff 9,5 L"
   },
   {
    "unitModel": "M9540",
    "material": "W52SP-30016",
    "description": "KUBOTA OIL UDT13 (18 L)",
    "qty": 4,
    "uom": "PC",
    "intervals": [
     50,
     400,
     1000,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Transmission 60 L"
   },
   {
    "unitModel": "M9540",
    "material": "HH1C0-32430",
    "description": "CARTRIDGE,OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Oil filter per 600 Hm Ganti dst /Initial 50 Jam Diganti"
   },
   {
    "unitModel": "M9540",
    "material": "HHTA0-37710",
    "itc": "W9501-45101",
    "description": "ASSY FILTER (HYDRAULIC)",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     800,
     1000,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Hydraulic Oil Filter per 300-600 Hm/Initial 50 Jam Diganti"
   },
   {
    "unitModel": "M9540",
    "material": "HH166-43560",
    "description": "ASSY.CARTRIDGE (FUEL)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     1000,
     2000
    ],
    "support": "PS1-PS3 Support By Bina Pertiwi",
    "remarks": "Fuel Filter per 400-600 Hm dst"
   },
   {
    "unitModel": "M9540",
    "material": "1G311-43380",
    "description": "ELEMENT (SEPARATOR)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     1000,
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Element Fuel Sparator per 500-600 Hm dst"
   },
   {
    "unitModel": "M9540",
    "material": "3A155-11060",
    "description": "ASSY CLEANER,AIR O.B",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000,
     2000
    ],
    "support": "Provide By Customer"
   },
   {
    "unitModel": "M9540",
    "material": "W52SP-30038",
    "description": "KUBOTA COOLANT (4 L)",
    "qty": 3,
    "uom": "PC",
    "intervals": [
     2000
    ],
    "support": "Provide By Customer",
    "remarks": "Collant 10 L"
   }
  ]
 },
 {
  "family": "ATEX Transporter",
  "intervals": [
   50,
   200,
   400,
   600,
   800
  ],
  "months": [
   1,
   3,
   6,
   9,
   12
  ],
  "labels": [
   "PS1 (50H)",
   "PS2 (200H)",
   "PS3 (400H)",
   "PS4 (600H)",
   "PS5 (800H)"
  ],
  "rows": [
   {
    "unitModel": "BP511",
    "material": "114299-35110",
    "description": "ENGINE OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     600,
     800
    ],
    "remarks": "Pergantian Setiap 100 Hm"
   },
   {
    "unitModel": "BP511",
    "material": "114250-55121",
    "description": "FILTER ASSY, FUEL",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     400,
     800
    ],
    "remarks": "Pergantian Setiap 400 Hm"
   },
   {
    "unitModel": "BP511",
    "material": "114210-12590",
    "description": "ELEMENT ASSY (AIR)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     200,
     400,
     600,
     800
    ],
    "remarks": "Pergantian Setiap 100 Hm"
   },
   {
    "unitModel": "BP511",
    "material": "ATEX TRANSPORTER WITH ENGINE KUBOTA RD 65",
    "description": "ATEX TRANSPORTER WITH ENGINE KUBOTA RD 65",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50
    ]
   },
   {
    "unitModel": "BP511",
    "material": "1T156-43561-1",
    "description": "Element Fuel Filter",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     50,
     200,
     400,
     600,
     800
    ],
    "remarks": "Pergantian Setiap 200 Hm"
   },
   {
    "unitModel": "BP511",
    "material": "1T334-11081-1",
    "description": "Element Air Cleaner",
    "qty": 1,
    "uom": "PC",
    "intervals": [],
    "remarks": "Pergantian Setiap 2400 Hm"
   }
  ]
 },
 {
  "family": "Komatsu Genset",
  "intervals": [
   250,
   500,
   750,
   1000,
   1250,
   1500
  ],
  "months": [
   3,
   6,
   9,
   12,
   15,
   18
  ],
  "labels": [
   "PS1 (250H)",
   "PS2 (500H)",
   "PS3 (750H)",
   "PS4 (1000H)",
   "PS5 (1250H)",
   "PS6 (1500H)"
  ],
  "rows": [
   {
    "unitModel": "EGS65-6",
    "material": "600-311-7460",
    "description": "CARTRIDGE FUEL",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     500,
     1000,
     1500
    ],
    "support": "PS1 Support By Komatsu"
   },
   {
    "unitModel": "EGS65-6",
    "material": "600-211-2110",
    "itc": "600-211-2111",
    "description": "CARTRIDGE OIL",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS65-6",
    "material": "600-181-9500",
    "description": "AIR CLEANER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS65-6",
    "material": "600-411-1120",
    "description": "CORROSION RESSISTOR",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS90-6",
    "material": "6735-51-5143",
    "description": "OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS1 Support By Komatsu"
   },
   {
    "unitModel": "EGS90-6",
    "material": "6732-71-6112",
    "description": "FUEL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     500,
     1000,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS90-6",
    "material": "600-181-9500",
    "description": "AIR CLEANER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS90-6",
    "material": "600-411-1191",
    "description": "CORROSION RESSISTOR",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS90-6",
    "material": "600-181-6050",
    "description": "ELEMENT ASS'Y",
    "qty": 1,
    "uom": "PC",
    "intervals": [],
    "support": "PS2-PS3 Provide By Customer",
    "remarks": "1 PC On HM 2000"
   },
   {
    "unitModel": "EGS120-6",
    "material": "6735-51-5143",
    "description": "OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS1 Support By Komatsu"
   },
   {
    "unitModel": "EGS120-6",
    "material": "6732-71-6112",
    "description": "FUEL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     500,
     1000,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS120-6",
    "material": "600-181-9500",
    "description": "AIR CLEANER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS120-6",
    "material": "600-411-1191",
    "description": "CORROSION RESSISTOR",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS120-6",
    "material": "600-181-6050",
    "description": "ELEMENT ASS'Y",
    "qty": 1,
    "uom": "PC",
    "intervals": [],
    "support": "PS2-PS3 Provide By Customer",
    "remarks": "1 PC On HM 2000"
   },
   {
    "unitModel": "EGS160-6",
    "material": "6736-51-5141",
    "itc": "6736-51-5142",
    "description": "OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS1 Support By Komatsu"
   },
   {
    "unitModel": "EGS160-6",
    "material": "6732-71-6111",
    "itc": "6732-71-6112",
    "description": "FUEL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS160-6",
    "material": "600-411-1191",
    "description": "CORROSION RESSISTOR",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS160-6",
    "material": "600-185-3100",
    "description": "ELEMENT ASS'Y",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS240-6",
    "material": "600-211-1231",
    "description": "OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS1 Support By Komatsu"
   },
   {
    "unitModel": "EGS240-6",
    "material": "600-311-8293",
    "itc": "600-311-8321",
    "description": "FUEL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS240-6",
    "material": "600-411-1151",
    "description": "CORROSION RESSISTOR",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS240-6",
    "material": "6125-81-7032",
    "description": "ELEMENT ASS'Y",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS300-6",
    "material": "600-211-1231",
    "description": "OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS1 Support By Komatsu"
   },
   {
    "unitModel": "EGS300-6",
    "material": "600-311-8293",
    "itc": "600-311-8321",
    "description": "FUEL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS300-6",
    "material": "600-411-1151",
    "description": "CORROSION RESSISTOR",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS300-6",
    "material": "6125-81-7032",
    "description": "ELEMENT ASS'Y",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS360-6",
    "material": "600-211-1231",
    "description": "OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS1 Support By Komatsu"
   },
   {
    "unitModel": "EGS360-6",
    "material": "600-311-8293",
    "itc": "600-311-8321",
    "description": "FUEL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS360-6",
    "material": "600-411-1151",
    "description": "CORROSION RESSISTOR",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS360-6",
    "material": "6125-81-7032",
    "description": "ELEMENT ASS'Y",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS380-6",
    "material": "600-211-1231",
    "description": "OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS1 Support By Komatsu"
   },
   {
    "unitModel": "EGS380-6",
    "material": "600-311-8293",
    "itc": "600-311-8321",
    "description": "FUEL FILTER",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS380-6",
    "material": "600-411-1151",
    "description": "CORROSION RESSISTOR",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS380-6",
    "material": "6125-81-7032",
    "description": "ELEMENT ASS'Y",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS630-6",
    "material": "600-211-1231",
    "description": "OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     500,
     1000,
     1500
    ],
    "support": "PS1 Support By Komatsu"
   },
   {
    "unitModel": "EGS630-6",
    "material": "600-311-7132",
    "itc": "600-311-7111",
    "description": "FUEL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     500,
     1000,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS630-6",
    "material": "600-411-1171",
    "description": "CORROSION RESSISTOR",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS630-6",
    "material": "6128-81-7051",
    "description": "ELEMENT ASS'Y",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS630-6",
    "material": "600-212-1511",
    "itc": "600-212-1511NR",
    "description": "BY PASS FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS850-6",
    "material": "600-211-1231",
    "description": "OIL FILTER",
    "qty": 3,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS1 Support By Komatsu"
   },
   {
    "unitModel": "EGS850-6",
    "material": "600-311-8321",
    "description": "FUEL, CARTRIDGE",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     500,
     1000,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS850-6",
    "material": "600-411-1161",
    "description": "CORROTION,CARTRIDGE",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS850-6",
    "material": "6125-81-7032",
    "description": "ELEMENT ASS'Y",
    "qty": 2,
    "uom": "PC",
    "intervals": [],
    "support": "PS2-PS3 Provide By Customer",
    "remarks": "2 PC in HM 2000"
   },
   {
    "unitModel": "EGS1050-7",
    "material": "600-211-1231",
    "description": "CARTRIDGE OIL",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS1 Support By Komatsu"
   },
   {
    "unitModel": "EGS1050-7",
    "material": "600-319-3200",
    "description": "CARTRIDGE FUEL",
    "qty": 4,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS1050-7",
    "material": "600-411-1171",
    "description": "CARTRIDGE COROSION",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS1050-7",
    "material": "600-185-6100",
    "description": "ELEMENT AIR CLEANER",
    "qty": 2,
    "uom": "PC",
    "intervals": [],
    "support": "PS2-PS3 Provide By Customer",
    "remarks": "2 PC in HM 2000"
   },
   {
    "unitModel": "EGS1200-6",
    "material": "600-211-1231",
    "description": "OIL FILTER",
    "qty": 4,
    "uom": "PC",
    "intervals": [
     500,
     1000,
     1500
    ],
    "support": "PS1 Support By Komatsu"
   },
   {
    "unitModel": "EGS1200-6",
    "material": "600-311-7132",
    "itc": "600-311-7111",
    "description": "FUEL FILTER",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     500,
     1000,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS1200-6",
    "material": "600-411-1161",
    "description": "CORROTION RESISTOR",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS1200-6",
    "material": "561-02-62520",
    "description": "ELEMENT INNER",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS1200-6",
    "material": "561-02-62530",
    "description": "ELEMENT OUTER",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "EGS1200-6",
    "material": "600-212-1511",
    "itc": "600-212-1511NR",
    "description": "BY PASS FILTER",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   }
  ]
 },
 {
  "family": "Kirloskar Genset",
  "intervals": [
   250,
   500,
   750,
   1000,
   1250,
   1500
  ],
  "months": [
   3,
   6,
   9,
   12,
   15,
   18
  ],
  "labels": [
   "PS1 (250H)",
   "PS2 (500H)",
   "PS3 (750H)",
   "PS4 (1000H)",
   "PS5 (1250H)",
   "PS6 (1500H)"
  ],
  "rows": [
   {
    "unitModel": "KG15W",
    "material": "03.922.42.0.00",
    "description": "FUEL FILTER ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS1 Support By Kirloskar"
   },
   {
    "unitModel": "KG15W",
    "material": "04.586.03.0.00",
    "description": "MAIN ELEMENT FOR  AIR CLEANER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG15W",
    "material": "04.270.01.0.00",
    "description": "SPIN ON FILTER FOR LUBRICATING OIL",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG15W",
    "material": "4H.1493.01.0.00",
    "description": "V BELT ROULANDS (1250) MAKE",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG15A",
    "material": "03.922.42.0.00",
    "description": "FUEL FILTER ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS1 Support By Kirloskar"
   },
   {
    "unitModel": "KG15A",
    "material": "02.542.05.0.00",
    "description": "MAIN ELEMENT FOR  AIR CLEANER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG15A",
    "material": "02.320.02.0.00",
    "description": "SPIN ON FILTER FOR LUBRICATING OIL",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG15A",
    "material": "04.669.01.0.00",
    "description": "V BELT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG15A",
    "material": "04.465.01.0.00",
    "description": "V BELT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG20W",
    "material": "03.922.42.0.00",
    "description": "FUEL FILTER ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS1 Support By Kirloskar"
   },
   {
    "unitModel": "KG20W",
    "material": "04.586.03.0.00",
    "description": "MAIN ELEMENT FOR  AIR CLEANER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG20W",
    "material": "04.270.01.0.00",
    "description": "SPIN ON FILTER FOR LUBRICATING OIL",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG20W",
    "material": "4H.1493.01.0.00",
    "description": "POLY V BELT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG30W",
    "material": "03.922.42.0.00",
    "description": "FUEL FILTER ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS1 Support By Kirloskar"
   },
   {
    "unitModel": "KG30W",
    "material": "04.586.03.0.00",
    "description": "MAIN ELEMENT FOR  AIR CLEANER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG30W",
    "material": "04.270.01.0.00",
    "description": "SPIN ON FILTER FOR LUBRICATING OIL",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG30W",
    "material": "4H.1493.03.0.00",
    "description": "POLY V BELT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG35A",
    "material": "3H.132.01.0.00",
    "description": "PRIMARY ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS1 Support By Kirloskar"
   },
   {
    "unitModel": "KG35A",
    "material": "3H.132.02.0.00",
    "description": "SECONDARY ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG35A",
    "material": "04.586.03.0.00",
    "description": "MAIN ELEMENT FOR  AIR CLEANER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG35A",
    "material": "04.270.01.0.00",
    "description": "SPIN ON FILTER FOR LUBRICATING OIL",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG35A",
    "material": "04.465.01.0.00",
    "description": "V BELT COGGED (AVX 10 - 1280L) BLOWER PULLEY",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG35A",
    "material": "04.669.01.0.00",
    "description": "V BELT COGGED( AVX 10 - 1136) FOR ALTERNATOR PULLEY",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG40W",
    "material": "3H.132.01.0.00",
    "description": "PRIMARY ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS1 Support By Kirloskar"
   },
   {
    "unitModel": "KG40W",
    "material": "3H.132.02.0.00",
    "description": "SECONDARY ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG40W",
    "material": "04.586.03.0.00",
    "description": "MAIN ELEMENT FOR  AIR CLEANER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG40W",
    "material": "06.436.01.0.00",
    "description": "SPIN ON FILTER FOR LUBRICATING OIL",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG40W",
    "material": "4H.1531.01.0.00",
    "description": "V BELT ROULANDS (1250) MAKE",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG45A",
    "material": "3H.132.01.0.00",
    "description": "PRIMARY ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS1 Support By Kirloskar"
   },
   {
    "unitModel": "KG45A",
    "material": "3H.132.02.0.00",
    "description": "SECONDARY ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG45A",
    "material": "04.586.03.0.00",
    "description": "MAIN ELEMENT FOR  AIR CLEANER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG45A",
    "material": "04.270.01.0.00",
    "description": "SPIN ON FILTER FOR LUBRICATING OIL",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG45A",
    "material": "04.465.01.0.00",
    "description": "V BELT COGGED (AVX 10 - 1280L) BLOWER PULLEY",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG45A",
    "material": "04.669.01.0.00",
    "description": "V BELT COGGED( AVX 10 - 1136) FOR ALTERNATOR PULLEY",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG50A",
    "material": "3H.132.01.0.00",
    "description": "PRIMARY ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS1 Support By Kirloskar"
   },
   {
    "unitModel": "KG50A",
    "material": "3H.132.02.0.00",
    "description": "SECONDARY ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG50A",
    "material": "06.436.01.0.00",
    "description": "SPIN ON FILTER FOR LUBRICATING OIL",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG50A",
    "material": "06.032.04.0.00",
    "description": "BANDED COGGED BELT ( 2JAX52 - LP - 1352)",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG50A",
    "material": "60.139.01.0.00",
    "description": "V BELT A-45",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG62.5W",
    "material": "3H.132.01.0.00",
    "description": "PRIMARY ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS1 Support By Kirloskar"
   },
   {
    "unitModel": "KG62.5W",
    "material": "3H.132.02.0.00",
    "description": "SECONDARY ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG62.5W",
    "material": "06.757.03.0.00",
    "description": "MAIN ELEMENT FOR  AIR CLEANER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG62.5W",
    "material": "06.436.01.0.00",
    "description": "SPIN ON FILTER FOR LUBRICATING OIL",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG62.5W",
    "material": "4H.1531.01.0.00",
    "description": "V BELT ROUNLAND (1250) MAKE",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG70A",
    "material": "3H.132.01.0.00",
    "description": "PRIMARY ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS1 Support By Kirloskar"
   },
   {
    "unitModel": "KG70A",
    "material": "3H.132.02.0.00",
    "description": "SECONDARY ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG70A",
    "material": "06.048.01.0.00",
    "description": "MAIN ELEMENT FOR  AIR CLEANER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG70A",
    "material": "06.436.01.0.00",
    "description": "SPIN ON FILTER FOR LUBRICATING OIL",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG70A",
    "material": "06.032.03.0.00",
    "description": "V BELT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG70A",
    "material": "04.140.01.0.00",
    "description": "V BELT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG82.5W",
    "material": "3H.132.01.0.00",
    "description": "PRIMARY ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS1 Support By Kirloskar"
   },
   {
    "unitModel": "KG82.5W",
    "material": "3H.132.02.0.00",
    "description": "SECONDARY ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG82.5W",
    "material": "6H.411.02.0.00",
    "description": "MAIN ELEMENT FOR  AIR CLEANER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG82.5W",
    "material": "06.436.01.0.00",
    "description": "SPIN ON FILTER FOR LUBRICATING OIL",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG82.5W",
    "material": "4H.1531.01.0.00",
    "description": "V BELT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG100W",
    "material": "3H.132.01.0.00",
    "description": "PRIMARY ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS1 Support By Kirloskar"
   },
   {
    "unitModel": "KG100W",
    "material": "3H.132.02.0.00",
    "description": "SECONDARY ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG100W",
    "material": "6H.411.02.0.00",
    "description": "MAIN ELEMENT FOR  AIR CLEANER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG100W",
    "material": "06.436.01.0.00",
    "description": "SPIN ON FILTER FOR LUBRICATING OIL",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG100W",
    "material": "4H.1531.01.0.00",
    "description": "V BELT ROULANDS",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG100W",
    "material": "47.305.01.0.00",
    "description": "V BELT COGGED",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG125W",
    "material": "3H.132.01.0.00",
    "description": "PRIMARY ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS1 Support By Kirloskar"
   },
   {
    "unitModel": "KG125W",
    "material": "3H.132.02.0.00",
    "description": "SECONDARY ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG125W",
    "material": "6H.411.02.0.00",
    "description": "MAIN ELEMENT FOR  AIR CLEANER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG125W",
    "material": "06.436.01.0.00",
    "description": "SPIN ON FILTER FOR LUBRICATING OIL",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG125W",
    "material": "4H.1531.01.0.00",
    "description": "V BELT ROULANDS",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG125W",
    "material": "47.305.01.0.00",
    "description": "V BELT COGGED",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG160W",
    "material": "48.117.04.0.00",
    "description": "PRIMARY ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS1 Support By Kirloskar"
   },
   {
    "unitModel": "KG160W",
    "material": "48.117.05.0.00",
    "description": "SECONDARY ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG160W",
    "material": "6H.411.02.0.00",
    "description": "MAIN ELEMENT FOR  AIR CLEANER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG160W",
    "material": "06.436.01.0.00",
    "description": "SPIN ON FILTER FOR LUBRICATING OIL",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG160W",
    "material": "F6.184.02.0.00",
    "description": "V BELT 8 PK : 983",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG160W",
    "material": "F6.184.01.0.00",
    "description": "V BELT 4 PK : 1570",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG200W",
    "material": "48.117.04.0.00",
    "description": "PRIMARY ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS1 Support By Kirloskar"
   },
   {
    "unitModel": "KG200W",
    "material": "48.117.05.0.00",
    "description": "SECONDARY ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG200W",
    "material": "F6.729.03.0.00",
    "description": "MAIN ELEMENT FOR  AIR CLEANER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG200W",
    "material": "F6.729.04.0.00",
    "description": "AIR CLEANER SECONDARY ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG200W",
    "material": "06.436.01.0.00",
    "description": "SPIN ON FILTER FOR LUBRICATING OIL",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG200W",
    "material": "F6.184.02.0.00",
    "description": "POLY V BELT 8PK : 983",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG200W",
    "material": "F6.184.01.0.00",
    "description": "POLY V BELT 4PK : 1570",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG250W",
    "material": "48.117.04.0.00",
    "description": "FUEL FILTER ELEMENT PRE",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS1 Support By Kirloskar"
   },
   {
    "unitModel": "KG250W",
    "material": "48.117.05.0.00",
    "description": "FUEL FILTER ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG250W",
    "material": "F6.729.03.0.00",
    "description": "MAIN ELEMENT FOR  AIR CLEANER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG250W",
    "material": "F6.729.04.0.00",
    "description": "AIR CLEANER SECONDARY ELEMENT",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG250W",
    "material": "06.436.01.0.00",
    "description": "SPIN ON FILTER FOR LUBRICATING OIL",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG250W",
    "material": "F6.184.04.0.00",
    "description": "POLY V BELT 4 PK : 1515",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG250W",
    "material": "F6.184.03.0.00",
    "description": "POLY V BELT 8 PK :  1065",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG320WS",
    "material": "DV0.020.03.0.00",
    "description": "FUEL FILTER CARTRIDGE",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     500
    ],
    "support": "PS1 Support By Kirloskar",
    "remarks": "Already Update by TO Kirloskar"
   },
   {
    "unitModel": "KG320WS",
    "material": "DV0.014.11.0.00",
    "description": "LUB OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG320WS",
    "material": "DV0.014.27.0.00",
    "description": "LUB OIL FILTER - WITH KIRLOSKAR LOGO REVERSAL",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG320WS",
    "material": "DV8.040.23.0.00",
    "description": "FUEL FILTER & WATER SEPERATOR",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG320WS",
    "material": "F6.404.27.0.00",
    "description": "AIR FILTER PRIMARY",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG320WS",
    "material": "F6.404.28.0.00",
    "description": "AIR FILTER SAFETY",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG500WS",
    "material": "DV0.014.11.0.00",
    "description": "LUB OIL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     500
    ],
    "support": "PS1 Support By Kirloskar",
    "remarks": "Already Update by TO Kirloskar"
   },
   {
    "unitModel": "KG500WS",
    "material": "DV0.014.27.0.00",
    "description": "LUB OIL FILTER - WITH KIRLOSKAR LOGO REVERSAL",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG500WS",
    "material": "DV0.020.03.0.00",
    "description": "FUEL FILTER CARTRIDGE",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG500WS",
    "material": "DV8.040.23.0.PR",
    "description": "FUEL FILTER & WATER SEPERATOR-PARKER RACOR",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     500
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG500WS",
    "material": "F6.404.27.0.00",
    "description": "AIR FILTER PRIMARY",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG500WS",
    "material": "F6.404.28.0.00",
    "description": "AIR FILTER SAFETY",
    "qty": 2,
    "uom": "PC",
    "intervals": [
     1000
    ],
    "support": "PS2-PS3 Provide By Customer"
   },
   {
    "unitModel": "KG500WS",
    "material": "DV0.016.08.0.00",
    "description": "BELT V SECTION (BX 58- PITCH LENGTH 1520)",
    "qty": 1,
    "uom": "PC",
    "intervals": [],
    "support": "PS2-PS3 Provide By Customer",
    "remarks": "setiap 3000 jam"
   },
   {
    "unitModel": "KG500WS",
    "material": "DV2.016.01.0.00",
    "description": "V’ WRAPPED BELT, SPB AR 1170 (3 NOS. SET)",
    "qty": 1,
    "uom": "PC",
    "intervals": [],
    "support": "PS2-PS3 Provide By Customer",
    "remarks": "setiap 3000 jam"
   },
   {
    "unitModel": "KG220WS",
    "material": "06.436.01.0.00",
    "description": "SPIN ON FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS1 Support By Bina Pertiwi",
    "remarks": "Already Update by TO Kirloskar"
   },
   {
    "unitModel": "KG220WS",
    "material": "48.117.04.0.00",
    "description": "PRE FUEL FILTER CARTRIDGE",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS1 Support By Bina Pertiwi"
   },
   {
    "unitModel": "KG220WS",
    "material": "48.117.05.0.00",
    "description": "MICRO FUEL FILTER CARTRIDGE",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     750,
     1000,
     1250,
     1500
    ],
    "support": "PS1 Support By Bina Pertiwi"
   }
  ]
 },
 {
  "family": "Towerlamp",
  "intervals": [
   50,
   250,
   500,
   1000
  ],
  "months": [
   1,
   3,
   6,
   12
  ],
  "labels": [
   "Initial (50H)",
   "PS1 (250H)",
   "PS2 (500H)",
   "PS3 (1000H)"
  ],
  "rows": [
   {
    "unitModel": "AM-LTM-4000KS",
    "material": "FF5468",
    "description": "FUEL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ]
   },
   {
    "unitModel": "AM-LTM-4000KS",
    "material": "AF25550",
    "description": "AIR FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ]
   },
   {
    "unitModel": "AM-LTM-4000KS",
    "material": "LF3536",
    "description": "LUBE FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     1000
    ]
   },
   {
    "unitModel": "AM-LTM-4000KS",
    "material": "FF42003",
    "description": "FUEL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     500,
     1000
    ]
   },
   {
    "unitModel": "AM-LTM-4000KS",
    "material": "CC2869-P20",
    "description": "PG PLUS PREMIX P20L",
    "qty": 8,
    "uom": "Liter",
    "intervals": [],
    "remarks": "Periksa setiap 250 hours (ganti setiap 2000 hours )\r\n-Ganti setiap 4000 hours"
   },
   {
    "unitModel": "AM-LTM-4000KS",
    "material": "HEO-15W40-CI4-P18",
    "description": "DIESEL OIL SAE 15W40 CI4 18 LTR",
    "qty": 5,
    "uom": "Liter",
    "intervals": [
     250,
     500,
     1000
    ],
    "remarks": "Ganti setiap 250 hours"
   },
   {
    "unitModel": "AM-LTM-4000KS",
    "material": "SOLAR",
    "description": "SOLAR",
    "qty": 2,
    "uom": "Liter",
    "intervals": [
     50
    ]
   },
   {
    "unitModel": "AM-LTFH-6X480WMP",
    "material": "SOLAR",
    "description": "SOLAR",
    "qty": 2,
    "uom": "Liter",
    "intervals": [
     50
    ]
   },
   {
    "unitModel": "AM-LTFH-6X480WMP",
    "material": "FF5468",
    "description": "FUEL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ]
   },
   {
    "unitModel": "AM-LTFH-6X480WMP",
    "material": "AF25550",
    "description": "AIR FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     1000
    ]
   },
   {
    "unitModel": "AM-LTFH-6X480WMP",
    "material": "LF3536",
    "description": "LUBE FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     250,
     500,
     1000
    ]
   },
   {
    "unitModel": "AM-LTFH-6X480WMP",
    "material": "FF42003",
    "description": "FUEL FILTER",
    "qty": 1,
    "uom": "PC",
    "intervals": [
     500,
     1000
    ]
   },
   {
    "unitModel": "AM-LTFH-6X480WMP",
    "material": "CC2869-P20",
    "description": "PG PLUS PREMIX P20L",
    "qty": 8,
    "uom": "Liter",
    "intervals": [],
    "remarks": "Periksa setiap 250 hours (ganti setiap 2000 hours )\r\n-Ganti setiap 4000 hours"
   },
   {
    "unitModel": "AM-LTFH-6X480WMP",
    "material": "HEO-ISOVG-46-D200",
    "description": "HYD OIL ISO VG 46 2",
    "qty": 100,
    "uom": "Liter",
    "intervals": [],
    "remarks": "Periksa setiap 250 hours, ganti setiap 4000 hours"
   },
   {
    "unitModel": "AM-LTFH-6X480WMP",
    "material": "HEO-15W40-CI4-P18",
    "description": "DIESEL OIL SAE 15W40 CI4 18 LTR",
    "qty": 5,
    "uom": "Liter",
    "intervals": [
     250,
     500,
     1000
    ],
    "remarks": "Ganti setiap 250 hours"
   }
  ]
 }
]
export const SEED_CUSTOMERS: SeedCustomer[] = [
 {
  "id": "c1",
  "name": "PT ANTAREJA MAHADA MAKMUR",
  "code": "CUST-01"
 },
 {
  "id": "c2",
  "name": "PT UNITED TRACTORS TBK",
  "code": "CUST-02"
 },
 {
  "id": "c3",
  "name": "PT PINANG WITMAS SEJATI",
  "code": "CUST-03"
 },
 {
  "id": "c4",
  "name": "PT KIRANA MUSI PERSADA",
  "code": "CUST-04"
 },
 {
  "id": "c5",
  "name": "AGUNG PRATAMA LAMPUNG",
  "code": "CUST-05"
 },
 {
  "id": "c6",
  "name": "PT ALAM KARYA SEJAHTERA AKS",
  "code": "CUST-06"
 },
 {
  "id": "c7",
  "name": "PT AGRO MAKMUR ABADI",
  "code": "CUST-07"
 },
 {
  "id": "c8",
  "name": "PT STEELINDO WAHANA PERKASA",
  "code": "CUST-08"
 },
 {
  "id": "c9",
  "name": "PT. KERETA API LOGISTIK",
  "code": "CUST-09"
 },
 {
  "id": "c10",
  "name": "PT HINDOLI",
  "code": "CUST-10"
 },
 {
  "id": "c11",
  "name": "PT. SINERGI PROPERTI PRATAMA",
  "code": "CUST-11"
 },
 {
  "id": "c12",
  "name": "CV SEJAHTERA KARYA TEBU",
  "code": "CUST-12"
 },
 {
  "id": "c13",
  "name": "TARA BINTANG PERMAI",
  "code": "CUST-13"
 },
 {
  "id": "c14",
  "name": "SAWINDO KENCANA",
  "code": "CUST-14"
 },
 {
  "id": "c15",
  "name": "PT KENCANA SAWIT INDONESIA",
  "code": "CUST-15"
 }
]
export const SEED_UNITS: SeedUnit[] = [
 {
  "id": "u1",
  "customerName": "PT ANTAREJA MAHADA MAKMUR",
  "model": "FD50AYT-10",
  "serial": "141284",
  "delivery": "2025-12-06",
  "location": "GEDUNG OFFICE 8 LANTAI 8 UNIT A-H S, SUDIRMAN KAV 52-53 SENAYAN, KEBAYORAN, BARU JAKARTA SELATAN DKI JAKARTA"
 },
 {
  "id": "u2",
  "customerName": "PT ANTAREJA MAHADA MAKMUR",
  "model": "FD50AYT-10",
  "serial": "141264",
  "delivery": "2025-12-18",
  "location": "GEDUNG OFFICE 8 LANTAI 8 UNIT A-H S, SUDIRMAN KAV 52-53 SENAYAN, KEBAYORAN, BARU JAKARTA SELATAN DKI JAKARTA"
 },
 {
  "id": "u3",
  "customerName": "PT UNITED TRACTORS TBK",
  "model": "MU5702",
  "serial": "KBTM42DNJTTA19168",
  "delivery": "2026-02-28",
  "location": "JL. RAYA BEKASI KM.22, CAKUNG BARAT, CAKUNG, KOTA ADM., JAKARTA TIMUR DKI JAKARTA,"
 },
 {
  "id": "u4",
  "customerName": "PT PINANG WITMAS SEJATI",
  "model": "MX5100",
  "serial": "KBUL7BDRTT8D74728",
  "delivery": "2026-07-07",
  "location": "CITRA TOWERS, TOWER UTARA, LANTAI 22, JALAN BENYAMIN SUAEB, A26,, KEBON KOSONG, KEMAYORAN, KOTA ADM.",
  "warrantyEnd": "2027-08-23"
 },
 {
  "id": "u5",
  "customerName": "PT PINANG WITMAS SEJATI",
  "model": "MX5100",
  "serial": "KBUL7BDRPT8D74732",
  "delivery": "2026-07-07",
  "location": "CITRA TOWERS, TOWER UTARA, LANTAI 22, JALAN BENYAMIN SUAEB, A26,, KEBON KOSONG, KEMAYORAN, KOTA ADM.",
  "warrantyEnd": "2027-08-23"
 },
 {
  "id": "u6",
  "customerName": "PT KIRANA MUSI PERSADA",
  "model": "WPG1400B7",
  "serial": "12M33G1400/5",
  "delivery": "2026-02-23",
  "location": "JL Sekayu-Babat Toman KM 131,, Sukarami,  Sekayu,  Kab.Musi Banyuasin,, Sumatera Selatan,",
  "warrantyEnd": "2027-03-12"
 },
 {
  "id": "u7",
  "customerName": "AGUNG PRATAMA LAMPUNG",
  "model": "M9540",
  "serial": "KBUMAEDRHT8BA0816",
  "delivery": "2026-07-14",
  "location": "JL DIPONEGORO NO. 47 A/B, RT. 000, RW.000, GULAK GALIK, TELUKBETUNG UTARA,, KOTA BANDAR LAMPUNG, LAMPUNG,",
  "warrantyEnd": "2027-07-26"
 },
 {
  "id": "u8",
  "customerName": "PT ALAM KARYA SEJAHTERA AKS",
  "model": "MX5100",
  "serial": "KBUL7BDRAT8A74583",
  "delivery": "2026-02-25",
  "location": "CITRA TOWER TOWER UTARA LANTAI 22, JL. BENYAMIN SUAEB BLOK A6 KEBON KOSONG,, KEMAYORAN KOTA ADM. JAKARTA PUSAT",
  "warrantyEnd": "2027-04-07"
 },
 {
  "id": "u9",
  "customerName": "PT AGRO MAKMUR ABADI",
  "model": "MX5100",
  "serial": "KBUL7BDRCT8A74578",
  "delivery": "2026-02-25",
  "location": "CITRA TOWER, TOWER UTARA LANTAI, 22, JALAN BENYAMIN SUAEB, BLOK A6,, KEBON KOSONG, KEMAYORAN, KOTA ADM.",
  "warrantyEnd": "2027-04-07"
 },
 {
  "id": "u10",
  "customerName": "PT AGRO MAKMUR ABADI",
  "model": "MX5100",
  "serial": "KBUL7BDRET8A74586",
  "delivery": "2026-02-25",
  "location": "CITRA TOWER, TOWER UTARA LANTAI, 22, JALAN BENYAMIN SUAEB, BLOK A6,, KEBON KOSONG, KEMAYORAN, KOTA ADM.",
  "warrantyEnd": "2027-04-07"
 },
 {
  "id": "u11",
  "customerName": "PT UNITED TRACTORS TBK",
  "model": "FD50AYT-10",
  "serial": "141279",
  "delivery": "2026-03-12",
  "location": "JL. RAYA BEKASI KM.22, CAKUNG BARAT, CAKUNG, KOTA ADM., JAKARTA TIMUR DKI JAKARTA,",
  "warrantyEnd": "2027-04-10"
 },
 {
  "id": "u12",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "model": "MX5100",
  "serial": "KBUL7BDRHT8A74585",
  "delivery": "2026-04-30",
  "location": "CITRA TOWERS, TOWER UTARA LANTAI, 22, JALAN BENYAMIN SUAEB, BLOK A6,, KEBON KOSONG, KEMAYORAN, KOTA ADM.",
  "warrantyEnd": "2027-04-08"
 },
 {
  "id": "u13",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "model": "MX5100",
  "serial": "KBUL7BDRVT8A74582",
  "delivery": "2026-04-30",
  "location": "CITRA TOWERS, TOWER UTARA LANTAI, 22, JALAN BENYAMIN SUAEB, BLOK A6,, KEBON KOSONG, KEMAYORAN, KOTA ADM.",
  "warrantyEnd": "2027-04-08"
 },
 {
  "id": "u14",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "model": "MX5100",
  "serial": "KBUL7BDRCT8A74581",
  "delivery": "2026-04-30",
  "location": "CITRA TOWERS, TOWER UTARA LANTAI, 22, JALAN BENYAMIN SUAEB, BLOK A6,, KEBON KOSONG, KEMAYORAN, KOTA ADM.",
  "warrantyEnd": "2027-04-08"
 },
 {
  "id": "u15",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "model": "MX5100",
  "serial": "KBUL7BDRLT8A74584",
  "delivery": "2026-04-30",
  "location": "CITRA TOWERS, TOWER UTARA LANTAI, 22, JALAN BENYAMIN SUAEB, BLOK A6,, KEBON KOSONG, KEMAYORAN, KOTA ADM.",
  "warrantyEnd": "2027-04-08"
 },
 {
  "id": "u16",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "model": "MX5100",
  "serial": "KBUL7BDRJT8A74580",
  "delivery": "2026-04-30",
  "location": "CITRA TOWERS, TOWER UTARA LANTAI, 22, JALAN BENYAMIN SUAEB, BLOK A6,, KEBON KOSONG, KEMAYORAN, KOTA ADM.",
  "warrantyEnd": "2027-04-08"
 },
 {
  "id": "u17",
  "customerName": "PT. KERETA API LOGISTIK",
  "model": "FD100-8",
  "serial": "9392",
  "delivery": "2025-08-28",
  "location": "Jl. K.H. Wahid Hasyim No.11A, Kebon Sirih, Menteng",
  "warrantyEnd": "2026-09-16"
 },
 {
  "id": "u18",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "model": "MX5100",
  "serial": "KBUL7BDRJT8D74734",
  "delivery": "2026-06-29",
  "location": "CITRA TOWERS, TOWER UTARA LANTAI, 22, JALAN BENYAMIN SUAEB, BLOK A6,, KEBON KOSONG, KEMAYORAN, KOTA ADM.",
  "warrantyEnd": "2027-08-04"
 },
 {
  "id": "u19",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "model": "MX5100",
  "serial": "KBUL7BDRCT8D74730",
  "delivery": "2026-06-29",
  "location": "CITRA TOWERS, TOWER UTARA LANTAI, 22, JALAN BENYAMIN SUAEB, BLOK A6,, KEBON KOSONG, KEMAYORAN, KOTA ADM.",
  "warrantyEnd": "2027-08-06"
 },
 {
  "id": "u20",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "model": "MX5100",
  "serial": "KBUL7BDRCT8D74735",
  "delivery": "2026-06-29",
  "location": "CITRA TOWERS, TOWER UTARA LANTAI, 22, JALAN BENYAMIN SUAEB, BLOK A6,, KEBON KOSONG, KEMAYORAN, KOTA ADM.",
  "warrantyEnd": "2027-08-06"
 },
 {
  "id": "u21",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "model": "MX5100",
  "serial": "KBUL7BDRHT8D74739",
  "delivery": "2026-06-29",
  "location": "CITRA TOWERS, TOWER UTARA LANTAI, 22, JALAN BENYAMIN SUAEB, BLOK A6,, KEBON KOSONG, KEMAYORAN, KOTA ADM.",
  "warrantyEnd": "2027-08-06"
 },
 {
  "id": "u22",
  "customerName": "PT HINDOLI",
  "model": "M9540",
  "serial": "KBUMAEDRJS8J29676",
  "delivery": "2026-04-30",
  "location": "Wisma 46 Kota BNI Lt.26 Suite 26.01, Karet Tengsin Tanah Abang Jakarta Pusat, DKI Jakarta",
  "warrantyEnd": "2027-05-10"
 },
 {
  "id": "u23",
  "customerName": "PT HINDOLI",
  "model": "M9540",
  "serial": "KBUMAEDRHT8BA0802",
  "delivery": "2026-04-30",
  "location": "Wisma 46 Kota BNI Lt.26 Suite 26.01, Karet Tengsin Tanah Abang Jakarta Pusat, DKI Jakarta",
  "warrantyEnd": "2027-05-10"
 },
 {
  "id": "u24",
  "customerName": "PT. SINERGI PROPERTI PRATAMA",
  "model": "69WS50",
  "serial": "4H.6487.3802500012",
  "delivery": "2026-03-31",
  "location": "JL SUNAN KALIJAGA, 63, MELAWAI,, KEBAYORAN BARU, KOTA ADM. JAKARTA, SELATAN, DKI JAKARTA,",
  "warrantyEnd": "2027-04-24"
 },
 {
  "id": "u25",
  "customerName": "PT. SINERGI PROPERTI PRATAMA",
  "model": "110WS50",
  "serial": "4H.6687.3802400003",
  "delivery": "2026-03-31",
  "location": "JL SUNAN KALIJAGA, 63, MELAWAI,, KEBAYORAN BARU, KOTA ADM. JAKARTA, SELATAN, DKI JAKARTA,",
  "warrantyEnd": "2027-04-26"
 },
 {
  "id": "u26",
  "customerName": "CV SEJAHTERA KARYA TEBU",
  "model": "B2440S",
  "serial": "KBUB9BDRLTTA44083",
  "delivery": "2026-03-11",
  "location": "JL. P. SARI IV NOMOR 141 RT.009, RW.000 PERUMNAS WAY KANDIS, TANJUNG, SENANG, KOTA BANDAR LAMPUNG, LAMPUNG",
  "warrantyEnd": "2027-04-08"
 },
 {
  "id": "u27",
  "customerName": "PT UNITED TRACTORS TBK",
  "model": "FD50AYT-10",
  "serial": "140863",
  "delivery": "2025-06-28",
  "location": "JL. RAYA BEKASI KM.22, CAKUNG BARAT, CAKUNG, KOTA ADM., JAKARTA TIMUR DKI JAKARTA,",
  "warrantyEnd": "2026-09-07"
 },
 {
  "id": "u28",
  "customerName": "PT ANTAREJA MAHADA MAKMUR",
  "model": "FD50AYT-10",
  "serial": "141323",
  "delivery": "2026-03-06",
  "location": "GEDUNG OFFICE 8 LANTAI 8 UNIT A-H S, SUDIRMAN KAV 52-53 SENAYAN, KEBAYORAN, BARU JAKARTA SELATAN DKI JAKARTA",
  "warrantyEnd": "2027-04-10"
 },
 {
  "id": "u29",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "model": "MX5100",
  "serial": "KBUL7BDRTT8D74731",
  "delivery": "2026-06-29",
  "location": "CITRA TOWERS, TOWER UTARA LANTAI, 22, JALAN BENYAMIN SUAEB, BLOK A6,, KEBON KOSONG, KEMAYORAN, KOTA ADM.",
  "warrantyEnd": "2027-07-30"
 },
 {
  "id": "u30",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "model": "MX5100",
  "serial": "KBUL7BDRTT8D74745",
  "delivery": "2026-06-29",
  "location": "CITRA TOWERS, TOWER UTARA LANTAI, 22, JALAN BENYAMIN SUAEB, BLOK A6,, KEBON KOSONG, KEMAYORAN, KOTA ADM.",
  "warrantyEnd": "2027-07-30"
 },
 {
  "id": "u31",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "model": "MX5100",
  "serial": "KBUL7BDRCT8D74744",
  "delivery": "2026-06-29",
  "location": "CITRA TOWERS, TOWER UTARA LANTAI, 22, JALAN BENYAMIN SUAEB, BLOK A6,, KEBON KOSONG, KEMAYORAN, KOTA ADM.",
  "warrantyEnd": "2027-07-30"
 },
 {
  "id": "u32",
  "customerName": "TARA BINTANG PERMAI",
  "model": "MX5100",
  "serial": "KBUL7BDRVP8G73956",
  "delivery": "2025-10-07",
  "location": "JL UTAN KAYU RAYA, 63, UTAN KAYU, UTARA, MATRAMAN, KOTA ADM., JAKARTA TIMUR, DKI JAKARTA,",
  "warrantyEnd": "2026-10-15"
 },
 {
  "id": "u33",
  "customerName": "PT HINDOLI",
  "model": "M9540",
  "serial": "KBUMAEDRTS8F29252",
  "delivery": "2025-12-19",
  "location": "Wisma 46 Kota BNI Lt.26 Suite 26.01, Karet Tengsin Tanah Abang Jakarta Pusat, DKI Jakarta",
  "warrantyEnd": "2027-01-25"
 },
 {
  "id": "u34",
  "customerName": "PT HINDOLI",
  "model": "M9540",
  "serial": "KBUMAEDRTS8J29706",
  "delivery": "2026-01-30",
  "location": "Wisma 46 Kota BNI Lt.26 Suite 26.01, Karet Tengsin Tanah Abang Jakarta Pusat, DKI Jakarta",
  "warrantyEnd": "2027-02-26"
 },
 {
  "id": "u35",
  "customerName": "SAWINDO KENCANA",
  "model": "MU5702",
  "serial": "KBTM42DNTTTA19148",
  "delivery": "2026-02-18",
  "location": "GEDUNG KENCANA TOWER LT. 9, KOMPLEK PERKANTORAN BUSINESS PARK, KEBON JERUK JL RAYA MERUYA ILIR, 88,",
  "warrantyEnd": "2027-03-16"
 },
 {
  "id": "u36",
  "customerName": "PT KENCANA SAWIT INDONESIA",
  "model": "L3228",
  "serial": "KBULRADRJTTA01632",
  "delivery": "2026-04-29",
  "location": "GEDUNG MULTIVISION TOWER, LANTAI 15, JALAN KUNINGAN MULIA 9B, KARET KUNINGAN SETIABUDI KOTA ADM.",
  "warrantyEnd": "2027-05-08"
 }
]
export const SEED_PLANS: SeedPlan[] = [
 {
  "id": "p1",
  "serial": "141284",
  "model": "FD50AYT-10",
  "customerName": "PT ANTAREJA MAHADA MAKMUR",
  "ps": "FGC",
  "planDate": "2025-12-06"
 },
 {
  "id": "p2",
  "serial": "141264",
  "model": "FD50AYT-10",
  "customerName": "PT ANTAREJA MAHADA MAKMUR",
  "ps": "FGC",
  "planDate": "2025-12-18"
 },
 {
  "id": "p3",
  "serial": "KBTM42DNJTTA19168",
  "model": "MU5702",
  "customerName": "PT UNITED TRACTORS TBK",
  "ps": "FGC",
  "planDate": "2026-02-28"
 },
 {
  "id": "p4",
  "serial": "KBUL7BDRTT8D74728",
  "model": "MX5100",
  "customerName": "PT PINANG WITMAS SEJATI",
  "ps": "FGC",
  "planDate": "2026-07-07"
 },
 {
  "id": "p5",
  "serial": "KBUL7BDRPT8D74732",
  "model": "MX5100",
  "customerName": "PT PINANG WITMAS SEJATI",
  "ps": "FGC",
  "planDate": "2026-07-07"
 },
 {
  "id": "p6",
  "serial": "12M33G1400/5",
  "model": "WPG1400B7",
  "customerName": "PT KIRANA MUSI PERSADA",
  "ps": "PS2",
  "planDate": "2026-08-10"
 },
 {
  "id": "p7",
  "serial": "KBUMAEDRHT8BA0816",
  "model": "M9540",
  "customerName": "AGUNG PRATAMA LAMPUNG",
  "ps": "PS1",
  "planDate": "2026-08-26"
 },
 {
  "id": "p8",
  "serial": "KBUL7BDRAT8A74583",
  "model": "MX5100",
  "customerName": "PT ALAM KARYA SEJAHTERA AKS",
  "ps": "PS2",
  "planDate": "2026-09-03"
 },
 {
  "id": "p9",
  "serial": "KBUL7BDRCT8A74578",
  "model": "MX5100",
  "customerName": "PT AGRO MAKMUR ABADI",
  "ps": "PS2",
  "planDate": "2026-09-03"
 },
 {
  "id": "p10",
  "serial": "KBUL7BDRET8A74586",
  "model": "MX5100",
  "customerName": "PT AGRO MAKMUR ABADI",
  "ps": "PS2",
  "planDate": "2026-09-03"
 },
 {
  "id": "p11",
  "serial": "141279",
  "model": "FD50AYT-10",
  "customerName": "PT UNITED TRACTORS TBK",
  "ps": "PS2",
  "planDate": "2026-09-03"
 },
 {
  "id": "p12",
  "serial": "KBUL7BDRHT8A74585",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS2",
  "planDate": "2026-09-03"
 },
 {
  "id": "p13",
  "serial": "KBUL7BDRVT8A74582",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS2",
  "planDate": "2026-09-03"
 },
 {
  "id": "p14",
  "serial": "KBUL7BDRCT8A74581",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS2",
  "planDate": "2026-09-03"
 },
 {
  "id": "p15",
  "serial": "KBUL7BDRLT8A74584",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS2",
  "planDate": "2026-09-03"
 },
 {
  "id": "p16",
  "serial": "KBUL7BDRJT8A74580",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS2",
  "planDate": "2026-09-03"
 },
 {
  "id": "p17",
  "serial": "9392",
  "model": "FD100-8",
  "customerName": "PT. KERETA API LOGISTIK",
  "ps": "PS3",
  "planDate": "2026-09-03"
 },
 {
  "id": "p18",
  "serial": "KBUL7BDRJT8D74734",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS1",
  "planDate": "2026-09-04"
 },
 {
  "id": "p19",
  "serial": "KBUL7BDRCT8D74730",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS1",
  "planDate": "2026-09-06"
 },
 {
  "id": "p20",
  "serial": "KBUL7BDRCT8D74735",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS1",
  "planDate": "2026-09-06"
 },
 {
  "id": "p21",
  "serial": "KBUL7BDRHT8D74739",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS1",
  "planDate": "2026-09-06"
 },
 {
  "id": "p22",
  "serial": "KBUMAEDRJS8J29676",
  "model": "M9540",
  "customerName": "PT HINDOLI",
  "ps": "PS2",
  "planDate": "2026-09-08"
 },
 {
  "id": "p23",
  "serial": "KBUMAEDRHT8BA0802",
  "model": "M9540",
  "customerName": "PT HINDOLI",
  "ps": "PS2",
  "planDate": "2026-09-08"
 },
 {
  "id": "p24",
  "serial": "4H.6487.3802500012",
  "model": "69WS50",
  "customerName": "PT. SINERGI PROPERTI PRATAMA",
  "ps": "PS2",
  "planDate": "2026-09-15"
 },
 {
  "id": "p25",
  "serial": "4H.6687.3802400003",
  "model": "110WS50",
  "customerName": "PT. SINERGI PROPERTI PRATAMA",
  "ps": "PS2",
  "planDate": "2026-09-20"
 },
 {
  "id": "p26",
  "serial": "KBUB9BDRLTTA44083",
  "model": "B2440S",
  "customerName": "CV SEJAHTERA KARYA TEBU",
  "ps": "PS2",
  "planDate": "2026-10-06"
 },
 {
  "id": "p27",
  "serial": "140863",
  "model": "FD50AYT-10",
  "customerName": "PT UNITED TRACTORS TBK",
  "ps": "PS3",
  "planDate": "2026-11-01"
 },
 {
  "id": "p28",
  "serial": "141323",
  "model": "FD50AYT-10",
  "customerName": "PT ANTAREJA MAHADA MAKMUR",
  "ps": "PS2",
  "planDate": "2026-11-08"
 },
 {
  "id": "p29",
  "serial": "KBUMAEDRHT8BA0816",
  "model": "M9540",
  "customerName": "AGUNG PRATAMA LAMPUNG",
  "ps": "PS2",
  "planDate": "2026-11-24"
 },
 {
  "id": "p30",
  "serial": "KBUL7BDRTT8D74731",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS2",
  "planDate": "2026-11-28"
 },
 {
  "id": "p31",
  "serial": "KBUL7BDRTT8D74745",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS2",
  "planDate": "2026-11-28"
 },
 {
  "id": "p32",
  "serial": "KBUL7BDRCT8D74744",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS2",
  "planDate": "2026-11-28"
 },
 {
  "id": "p33",
  "serial": "KBUL7BDRJT8D74734",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS2",
  "planDate": "2026-12-03"
 },
 {
  "id": "p34",
  "serial": "KBUL7BDRCT8D74730",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS2",
  "planDate": "2026-12-05"
 },
 {
  "id": "p35",
  "serial": "KBUL7BDRCT8D74735",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS2",
  "planDate": "2026-12-05"
 },
 {
  "id": "p36",
  "serial": "KBUL7BDRHT8D74739",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS2",
  "planDate": "2026-12-05"
 },
 {
  "id": "p37",
  "serial": "KBUL7BDRVP8G73956",
  "model": "MX5100",
  "customerName": "TARA BINTANG PERMAI",
  "ps": "PS3",
  "planDate": "2026-12-12"
 },
 {
  "id": "p38",
  "serial": "KBUMAEDRTS8F29252",
  "model": "M9540",
  "customerName": "PT HINDOLI",
  "ps": "PS3",
  "planDate": "2027-01-03"
 },
 {
  "id": "p39",
  "serial": "KBUMAEDRTS8J29706",
  "model": "M9540",
  "customerName": "PT HINDOLI",
  "ps": "PS3",
  "planDate": "2027-01-03"
 },
 {
  "id": "p40",
  "serial": "KBTM42DNTTTA19148",
  "model": "MU5702",
  "customerName": "SAWINDO KENCANA",
  "ps": "PS3",
  "planDate": "2027-01-03"
 },
 {
  "id": "p41",
  "serial": "12M33G1400/5",
  "model": "WPG1400B7",
  "customerName": "PT KIRANA MUSI PERSADA",
  "ps": "PS3",
  "planDate": "2027-02-06"
 },
 {
  "id": "p42",
  "serial": "KBUL7BDRAT8A74583",
  "model": "MX5100",
  "customerName": "PT ALAM KARYA SEJAHTERA AKS",
  "ps": "PS3",
  "planDate": "2027-03-02"
 },
 {
  "id": "p43",
  "serial": "KBUL7BDRCT8A74578",
  "model": "MX5100",
  "customerName": "PT AGRO MAKMUR ABADI",
  "ps": "PS3",
  "planDate": "2027-03-02"
 },
 {
  "id": "p44",
  "serial": "KBUL7BDRET8A74586",
  "model": "MX5100",
  "customerName": "PT AGRO MAKMUR ABADI",
  "ps": "PS3",
  "planDate": "2027-03-02"
 },
 {
  "id": "p45",
  "serial": "141279",
  "model": "FD50AYT-10",
  "customerName": "PT UNITED TRACTORS TBK",
  "ps": "PS3",
  "planDate": "2027-03-02"
 },
 {
  "id": "p46",
  "serial": "KBUL7BDRHT8A74585",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS3",
  "planDate": "2027-03-02"
 },
 {
  "id": "p47",
  "serial": "KBUL7BDRVT8A74582",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS3",
  "planDate": "2027-03-02"
 },
 {
  "id": "p48",
  "serial": "KBUL7BDRCT8A74581",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS3",
  "planDate": "2027-03-02"
 },
 {
  "id": "p49",
  "serial": "KBUL7BDRLT8A74584",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS3",
  "planDate": "2027-03-02"
 },
 {
  "id": "p50",
  "serial": "KBUL7BDRJT8A74580",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS3",
  "planDate": "2027-03-02"
 },
 {
  "id": "p51",
  "serial": "KBULRADRJTTA01632",
  "model": "L3228",
  "customerName": "PT KENCANA SAWIT INDONESIA",
  "ps": "PS3",
  "planDate": "2027-03-06"
 },
 {
  "id": "p52",
  "serial": "KBUMAEDRJS8J29676",
  "model": "M9540",
  "customerName": "PT HINDOLI",
  "ps": "PS3",
  "planDate": "2027-03-07"
 },
 {
  "id": "p53",
  "serial": "KBUMAEDRHT8BA0802",
  "model": "M9540",
  "customerName": "PT HINDOLI",
  "ps": "PS3",
  "planDate": "2027-03-07"
 },
 {
  "id": "p54",
  "serial": "4H.6487.3802500012",
  "model": "69WS50",
  "customerName": "PT. SINERGI PROPERTI PRATAMA",
  "ps": "PS3",
  "planDate": "2027-03-14"
 },
 {
  "id": "p55",
  "serial": "4H.6687.3802400003",
  "model": "110WS50",
  "customerName": "PT. SINERGI PROPERTI PRATAMA",
  "ps": "PS3",
  "planDate": "2027-03-19"
 },
 {
  "id": "p56",
  "serial": "KBUB9BDRLTTA44083",
  "model": "B2440S",
  "customerName": "CV SEJAHTERA KARYA TEBU",
  "ps": "PS3",
  "planDate": "2027-04-04"
 },
 {
  "id": "p57",
  "serial": "141323",
  "model": "FD50AYT-10",
  "customerName": "PT ANTAREJA MAHADA MAKMUR",
  "ps": "PS3",
  "planDate": "2027-05-07"
 },
 {
  "id": "p58",
  "serial": "KBUMAEDRHT8BA0816",
  "model": "M9540",
  "customerName": "AGUNG PRATAMA LAMPUNG",
  "ps": "PS3",
  "planDate": "2027-05-23"
 },
 {
  "id": "p59",
  "serial": "KBUL7BDRTT8D74731",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS3",
  "planDate": "2027-05-27"
 },
 {
  "id": "p60",
  "serial": "KBUL7BDRTT8D74745",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS3",
  "planDate": "2027-05-27"
 },
 {
  "id": "p61",
  "serial": "KBUL7BDRCT8D74744",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS3",
  "planDate": "2027-05-27"
 },
 {
  "id": "p62",
  "serial": "KBUL7BDRJT8D74734",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS3",
  "planDate": "2027-06-01"
 },
 {
  "id": "p63",
  "serial": "KBUL7BDRCT8D74730",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS3",
  "planDate": "2027-06-03"
 },
 {
  "id": "p64",
  "serial": "KBUL7BDRCT8D74735",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS3",
  "planDate": "2027-06-03"
 },
 {
  "id": "p65",
  "serial": "KBUL7BDRHT8D74739",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS3",
  "planDate": "2027-06-03"
 },
 {
  "id": "p66",
  "serial": "4H.6487.3802500012",
  "model": "69WS50",
  "customerName": "PT. SINERGI PROPERTI PRATAMA",
  "ps": "PS1",
  "planDate": "2026-06-17",
  "woStatus": "CRTD"
 },
 {
  "id": "p67",
  "serial": "141323",
  "model": "FD50AYT-10",
  "customerName": "PT ANTAREJA MAHADA MAKMUR",
  "ps": "PS1",
  "planDate": "2026-08-10",
  "woStatus": "CRTD"
 },
 {
  "id": "p68",
  "serial": "KBUL7BDRTT8D74731",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS1",
  "planDate": "2026-08-30",
  "woStatus": "REL"
 },
 {
  "id": "p69",
  "serial": "KBUL7BDRTT8D74745",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS1",
  "planDate": "2026-08-30",
  "woStatus": "REL"
 },
 {
  "id": "p70",
  "serial": "KBUL7BDRCT8D74744",
  "model": "MX5100",
  "customerName": "PT STEELINDO WAHANA PERKASA",
  "ps": "PS1",
  "planDate": "2026-08-30",
  "woStatus": "REL"
 }
]
