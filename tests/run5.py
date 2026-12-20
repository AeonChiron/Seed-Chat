import asyncio, json
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        pg = await b.new_page(viewport={"width":2546,"height":1380}); errs=[]
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: errs.append("console: "+m.text) if m.type=="error" else None)
        await pg.goto("http://localhost:8765/"); await pg.wait_for_timeout(2500)
        cdp = await pg.context.new_cdp_session(pg)
        m = await cdp.send("Page.getAppManifest")
        print("manifest errors:", m.get("errors"), "| url:", m.get("url"))
        try:
            inst = await cdp.send("Page.getInstallabilityErrors"); print("installability errors:", inst.get("installabilityErrors"))
        except Exception as e: print("installability check n/a:", e)
        print("sw:", await pg.evaluate("navigator.serviceWorker.getRegistration().then(r=>r?r.active?.state||'registered':'none')"))
        print("favicon ok:", await pg.evaluate("fetch('/icons/icon-192.png').then(r=>r.status)"))
        await pg.click("#openSetup"); await pg.wait_for_timeout(900)
        print("app card:", (await pg.inner_text("#sheetBody")).split("Voice typing")[0].split("App",1)[-1].strip().replace("\n"," | ")[:300])
        await pg.keyboard.press("Escape"); await pg.wait_for_timeout(200)
        await pg.screenshot(path="/home/claude/test/v14-home.png")
        print("errors:", errs)
        await b.close()
asyncio.run(main())
