import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { request } from "node:http";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const serverPath = fileURLToPath(new URL("../src/server.js", import.meta.url));
let server;
let port;

before(async () => {
  server = spawn(process.execPath, [serverPath], {
    env: { ...process.env, HOST: "127.0.0.1", PORT: "0" },
    stdio: ["ignore", "pipe", "inherit"]
  });
  port = await new Promise((resolve, reject) => {
    let output = "";
    server.stdout.setEncoding("utf8");
    server.stdout.on("data", (chunk) => {
      output += chunk;
      const match = output.match(/listening at http:\/\/[^\s]+:(\d+)/);
      if (match) {
        resolve(Number(match[1]));
      }
    });
    server.once("error", reject);
    server.once("exit", (code) => reject(new Error(`Server exited early with code ${code}`)));
  });
});

after(() => {
  server?.kill();
});

function responseFor(path, { method = "GET", headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const outgoing = request({ host: "127.0.0.1", port, path, method, headers }, (response) => {
      response.resume();
      response.on("end", () => resolve(response));
    });
    outgoing.on("error", reject);
    outgoing.end();
  });
}

async function statusFor(path, headers = {}) {
  return (await responseFor(path, { headers })).statusCode;
}

test("the server serves the panel and the engine module", async () => {
  assert.equal(await statusFor("/"), 200);
  assert.equal(await statusFor("/app.js"), 200);
  assert.equal(await statusFor("/src/engine.js"), 200);
  assert.equal(await statusFor("/missing.js"), 404);
});

test("malformed request paths return 400 rather than a server error", async () => {
  for (const path of ["/%", "/%E0%A4%A", "/%00", "/src/%00"]) {
    assert.equal(await statusFor(path), 400, path);
  }
});

test("an invalid Host header returns 400 rather than a server error", async () => {
  assert.equal(await statusFor("/", { host: "bad host" }), 400);
});

test("directory, file-as-folder and overlong paths return 404 rather than a server error", async () => {
  for (const path of ["/src/", "/index.html/extra", "/src/engine.js/extra", `/${"a".repeat(300)}`]) {
    assert.equal(await statusFor(path), 404, path);
  }
});

test("only the engine module is served from src", async () => {
  assert.equal(await statusFor("/src/engine.js"), 200);
  for (const path of ["/src/server.js", "/src/missing.js", "/src/%73erver.js"]) {
    assert.equal(await statusFor(path), 404, path);
  }
});

test("methods other than GET and HEAD return 405 with an Allow header", async () => {
  assert.equal((await responseFor("/", { method: "HEAD" })).statusCode, 200);
  for (const method of ["POST", "PUT", "DELETE", "OPTIONS"]) {
    const response = await responseFor("/", { method });
    assert.equal(response.statusCode, 405, method);
    assert.equal(response.headers.allow, "GET, HEAD", method);
  }
});
