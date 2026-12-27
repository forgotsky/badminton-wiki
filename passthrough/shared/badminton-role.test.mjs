import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import vm from "node:vm"
import { webcrypto } from "node:crypto"

function memoryStorage() {
  const data = new Map()
  return {
    getItem(key) {
      return data.has(key) ? data.get(key) : null
    },
    setItem(key, value) {
      data.set(String(key), String(value))
    },
    removeItem(key) {
      data.delete(String(key))
    },
  }
}

function loadRole() {
  const localStorage = memoryStorage()
  const sessionStorage = memoryStorage()
  const listeners = {}
  const sandbox = {
    console,
    Date,
    JSON,
    Math,
    String,
    Number,
    Array,
    Promise,
    TextEncoder,
    crypto: webcrypto,
    localStorage,
    sessionStorage,
    location: { pathname: "/hub/", search: "", hash: "", href: "http://127.0.0.1/hub/" },
    navigator: { userAgent: "node-test" },
    URL,
    URLSearchParams,
    CustomEvent: class CustomEvent {
      constructor(type, init) {
        this.type = type
        this.detail = init && init.detail
      }
    },
    document: {
      readyState: "loading",
      body: {
        classList: { add() {}, remove() {}, toggle() {} },
        insertBefore() {},
        appendChild() {},
        classListContains: false,
      },
      documentElement: { style: { setProperty() {}, removeProperty() {} } },
      addEventListener(type, fn) {
        listeners[type] = listeners[type] || []
        listeners[type].push(fn)
      },
      dispatchEvent() {},
      getElementById() { return null },
      querySelector() { return null },
      querySelectorAll() { return [] },
      createElement() {
        return {
          style: {},
          classList: { add() {}, remove() {}, toggle() {}, contains() { return false } },
          setAttribute() {},
          appendChild() {},
          addEventListener() {},
        }
      },
    },
    addEventListener() {},
    matchMedia() { return { matches: false } },
    requestAnimationFrame(fn) { fn() },
  }
  sandbox.window = sandbox
  sandbox.globalThis = sandbox
  const code = fs.readFileSync(new URL("./badminton-role.js", import.meta.url), "utf8")
  vm.runInNewContext(code, sandbox)
  return { api: sandbox.BWRole, localStorage, sessionStorage, code }
}

test("admin passcode helpers cache in localStorage and clear on logout", () => {
  const { api, sessionStorage, localStorage } = loadRole()
  assert.equal(typeof api.getAdminPasscode, "function")
  assert.equal(typeof api.setAdminPasscode, "function")
  assert.equal(typeof api.clearAdminPasscode, "function")
  assert.equal(api.getAdminPasscode(), "")
  api.setAdminPasscode("local-pass")
  assert.equal(localStorage.getItem("bw-admin-passcode"), "local-pass")
  assert.equal(sessionStorage.getItem("bw-admin-passcode"), null)
  assert.equal(api.getAdminPasscode(), "local-pass")
  localStorage.setItem("bw-admin-role", "admin")
  try { api.setAdmin(false) } catch {}
  assert.equal(localStorage.getItem("bw-admin-role"), null)
  assert.equal(localStorage.getItem("bw-admin-passcode"), null)
  assert.equal(sessionStorage.getItem("bw-admin-passcode"), null)
  assert.equal(api.getAdminPasscode(), "")
})

test("legacy sessionStorage passcode is still readable until logout", () => {
  const { api, sessionStorage, localStorage } = loadRole()
  sessionStorage.setItem("bw-admin-passcode", "legacy-session-pass")
  assert.equal(api.getAdminPasscode(), "legacy-session-pass")
  api.clearAdminPasscode()
  assert.equal(sessionStorage.getItem("bw-admin-passcode"), null)
  assert.equal(localStorage.getItem("bw-admin-passcode"), null)
})

test("logout clears cached passcode from both storages even if role flag is already gone", () => {
  const { api, sessionStorage, localStorage } = loadRole()
  api.setAdminPasscode("keep-until-logout")
  sessionStorage.setItem("bw-admin-passcode", "stale-session-pass")
  api.clearAdminPasscode()
  assert.equal(localStorage.getItem("bw-admin-passcode"), null)
  assert.equal(sessionStorage.getItem("bw-admin-passcode"), null)
})

test("verifyAdminPasscode accepts only the raw passcode hash match", async () => {
  const { api, code } = loadRole()
  assert.match(code, /localStorage\.setItem\(PASS_KEY/)
  assert.match(code, /localStorage\.removeItem\(PASS_KEY\)/)
  assert.match(code, /sessionStorage\.removeItem\(PASS_KEY\)/)
  assert.match(code, /setAdminPasscode\(val\)/)
  assert.equal(await api.verifyAdminPasscode("definitely-wrong-passcode"), false)
  assert.equal(await api.verifyAdminPasscode(""), false)
})

test("role helpers are exported on BWRole", () => {
  const { api } = loadRole()
  assert.equal(typeof api.verifyAdminPasscode, "function")
  assert.equal(typeof api.getAdminPasscode, "function")
  assert.equal(typeof api.setAdminPasscode, "function")
})
