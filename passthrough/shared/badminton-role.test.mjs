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

test("admin passcode helpers cache and clear sessionStorage", () => {
  const { api, sessionStorage, localStorage } = loadRole()
  assert.equal(typeof api.getAdminPasscode, "function")
  assert.equal(typeof api.setAdminPasscode, "function")
  assert.equal(typeof api.clearAdminPasscode, "function")
  assert.equal(api.getAdminPasscode(), "")
  api.setAdminPasscode("session-pass")
  assert.equal(sessionStorage.getItem("bw-admin-passcode"), "session-pass")
  assert.equal(api.getAdminPasscode(), "session-pass")
  api.setAdminPasscode("session-pass")
  localStorage.setItem("bw-admin-role", "admin")
  try { api.setAdmin(false) } catch {}
  assert.equal(localStorage.getItem("bw-admin-role"), null)
  assert.equal(sessionStorage.getItem("bw-admin-passcode"), null)
  assert.equal(api.getAdminPasscode(), "")
})

test("logout clears cached passcode even if role flag is already gone", () => {
  const { api, sessionStorage } = loadRole()
  api.setAdminPasscode("keep-until-logout")
  api.clearAdminPasscode()
  assert.equal(sessionStorage.getItem("bw-admin-passcode"), null)
})

test("verifyAdminPasscode accepts only the raw passcode hash match", async () => {
  const { api, code } = loadRole()
  assert.match(code, /sessionStorage\.setItem\(PASS_KEY/)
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
