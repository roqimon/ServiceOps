/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  // 1. branches: app token boleh baca (list/view) tapi TIDAK BOLEH ubah/create/delete
  //    PIN cabang tetap dipakai client untuk verifikasi login — tidak bisa dihapus.
  //    Risiko mitigated oleh rate-limit /api/auth/token + server proxy untuk perubahan.
  const branches = app.findCollectionByNameOrId("pbc_2536409462")
  branches.listRule = "@request.auth.id != ''"
  branches.viewRule = "@request.auth.id != ''"
  branches.createRule = null
  branches.updateRule = null
  branches.deleteRule = null
  app.save(branches)

  // 2. branch_databases: app token hanya BOLEH BACA — semua TULIS lewat server proxy
  //    Server punya superuser token + safety gate. Tanpa ini, siapa pun dengan app token
  //    bisa bypass safety gate dengan POST langsung ke PB.
  const bd = app.findCollectionByNameOrId("pbc_3690209172")
  bd.listRule = "@request.auth.id != '' || (total_units >= 0 && total_plans >= 0)"
  bd.viewRule = "@request.auth.id != ''"
  bd.createRule = null
  bd.updateRule = null
  bd.deleteRule = null
  app.save(bd)

  // 3. users: tetap terkunci ketat
  const users = app.findCollectionByNameOrId("_pb_users_auth_")
  users.createRule = null
  users.listRule = null
  app.save(users)

  // 4. branch_secrets: update-cadangan bagi superuser
  const secrets = app.findCollectionByNameOrId("pbc_4146973325")
  if (secrets) {
    secrets.listRule = null
    secrets.viewRule = null
    secrets.createRule = null
    secrets.updateRule = null
    secrets.deleteRule = null
    app.save(secrets)
  }
}, (app) => {
  const branches = app.findCollectionByNameOrId("pbc_2536409462")
  branches.listRule = "@request.auth.id != ''"
  branches.viewRule = "@request.auth.id != ''"
  branches.createRule = "(@request.auth.id != '' && @request.auth.email = 'app@serviceops.local')"
  branches.updateRule = "(@request.auth.id != '' && @request.auth.email = 'app@serviceops.local')"
  branches.deleteRule = "(@request.auth.id != '' && @request.auth.email = 'app@serviceops.local')"
  app.save(branches)

  const bd = app.findCollectionByNameOrId("pbc_3690209172")
  bd.listRule = "@request.auth.id != '' || (total_units >= 0 && total_plans >= 0)"
  bd.viewRule = "@request.auth.id != ''"
  bd.createRule = "(@request.auth.id != '' && @request.auth.email = 'app@serviceops.local')"
  bd.updateRule = "(@request.auth.id != '' && @request.auth.email = 'app@serviceops.local')"
  bd.deleteRule = "(@request.auth.id != '' && @request.auth.email = 'app@serviceops.local')"
  app.save(bd)

  const users = app.findCollectionByNameOrId("_pb_users_auth_")
  users.createRule = null
  users.listRule = null
  app.save(users)
})