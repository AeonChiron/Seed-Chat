import json, time, threading, sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
APP = sys.argv[1]
chats = {"v": "[]"}
class App(BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def send(self, code, typ, body):
        b = body.encode(); self.send_response(code); self.send_header("Content-Type", typ); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def guard(self):
        if self.path.startswith("/api/") and self.headers.get("X-Seed") != "1": self.send(403,"text/plain","Forbidden"); return False
        return True
    def do_GET(self):
        if not self.guard(): return
        if self.path == "/": self.send(200,"text/html; charset=utf-8",open(APP).read())
        elif self.path == "/api/ping": self.send(200,"application/json",'{"ok":true}')
        elif self.path == "/api/chats": self.send(200,"application/json",chats["v"])
        elif self.path == "/api/hw": self.send(200,"application/json",json.dumps({"totalGB":31.8,"freeGB":18.2,"gpus":["NVIDIA GeForce RTX 4070"],"vram":[],"nvidia":"NVIDIA GeForce RTX 4070, 12282","drive":"C","diskFreeGB":210.4,"ollama":"C:\\Users\\seed\\AppData\\Local\\Programs\\Ollama\\ollama.exe","ollamaHost":None}))
        else: self.send(404,"text/plain","no")
    def do_PUT(self):
        if not self.guard(): return
        n=int(self.headers["Content-Length"]); chats["v"]=self.rfile.read(n).decode(); self.send(200,"application/json",'{"ok":true}')
    def do_POST(self):
        if not self.guard(): return
        self.send(200,"application/json",'{"ok":true}')
class Ol(BaseHTTPRequestHandler):
    protocol_version="HTTP/1.1"
    def log_message(self,*a): pass
    def cors(self):
        o=self.headers.get("Origin")
        if o: self.send_header("Access-Control-Allow-Origin", o)
        self.send_header("Access-Control-Allow-Headers","Content-Type")
    def do_OPTIONS(self):
        self.send_response(204); self.cors(); self.send_header("Content-Length","0"); self.end_headers()
    def j(self, obj):
        b=json.dumps(obj).encode(); self.send_response(200); self.cors(); self.send_header("Content-Type","application/json"); self.send_header("Content-Length",str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        if self.path=="/api/version": self.j({"version":"0.40.21"})
        elif self.path=="/api/tags": self.j({"models":[{"name":"llama3.2:3b","size":2019393189}]})
    def do_POST(self):
        body=json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.send_response(200); self.cors(); self.send_header("Content-Type","application/x-ndjson"); self.send_header("Transfer-Encoding","chunked"); self.end_headers()
        def w(o):
            d=(json.dumps(o)+"\n").encode(); self.wfile.write(b"%x\r\n%s\r\n"%(len(d),d)); self.wfile.flush()
        if self.path=="/api/chat":
            open("lastchat.json","w").write(json.dumps(body))
            if body.get("think"):
                for t in ["The user", " says hi.", " Reply warmly."]: w({"message":{"role":"assistant","content":"","thinking":t},"done":False}); time.sleep(.15)
            for t in ["Hey Seed! ", "Here's a list:\n\n", "- **one**\n- two\n\n", "```js\nconsole.log(1)\n```\n", "<img src=x onerror=alert(1)><script>alert(2)</script>[bad](javascript:alert(3))"]:
                w({"message":{"role":"assistant","content":t},"done":False}); time.sleep(.15)
            w({"message":{"role":"assistant","content":""},"done":True,"eval_count":120,"eval_duration":3000000000})
        elif self.path=="/api/pull":
            for c in range(0,11): w({"status":"pulling abc","total":35200000000,"completed":c*3520000000}); time.sleep(.05)
            w({"status":"success"})
        self.wfile.write(b"0\r\n\r\n")
threading.Thread(target=ThreadingHTTPServer(("127.0.0.1",8765),App).serve_forever,daemon=True).start()
ThreadingHTTPServer(("127.0.0.1",11434),Ol).serve_forever()
