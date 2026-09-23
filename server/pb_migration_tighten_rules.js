/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  // 1. branches: only auth can list/view (hide pin from anon)
  const branches = app.findCollectionByNameOrId("pbc_2536409462")
  branches.listRule = "@request.auth.id != ''"
  branches.viewRule = "@request.auth.id != ''"
  branches.createRule = "(@request.auth.id != '' && @request.auth.email = 'app@serviceops.local')"
  branches.updateRule = "(@request.auth.id != '' && @request.auth.email = 'app@serviceops.local')"
  branches.deleteRule = "(@request.auth.id != '' && @request.auth.email = 'app@serviceops.local')"
  app.save(branches)

  // 2. branch_databases: only auth can read full data
  const bd = app.findCollectionByNameOrId("pbc_3690209172")
  // Allow anon to see branch_code + total counts (for navigation)
  bd.listRule = "@request.auth.id != '' || (total_units >= 0 && total_plans >= 0)"
  bd.viewRule = "@request.auth.id != ''"
  bd.createRule = "(@request.auth.id != '' && @request.auth.email = 'app@serviceops.local')"
  bd.updateRule = "(@request.auth.id != '' && @request.auth.email = 'app@serviceops.local')"
  bd.deleteRule = "(@request.auth.id != '' && @request.auth.email = 'app@serviceops.local')"
  app.save(bd)

  // 3. users: no anon create
  const users = app.findCollectionByNameOrId("_pb_users_auth_")
  users.createRule = null
  users.listRule = null
  app.save(users)
}, (app) => {
  const branches = app.findCollectionByNameOrId("pbc_2536409462")
  branches.listRule = ""
  branches.viewRule = ""
  branches.createRule = ""
  branches.deleteRule = ""
  branches.updateRule = ""
  app.save(branches)

  const bd = app.findCollectionByNameOrId("pbc_3690209172")
  bd.listRule = ""
  bd.viewRule = ""
  bd.createRule = ""
  bd.deleteRule = ""
  bd.updateRule = ""
  app.save(bd)

  const users = app.findCollectionByNameOrId("_pb_users_auth_")
  users.createRule = null
  users.listRule = ""
  app.save(users)
})