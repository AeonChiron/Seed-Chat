import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for w,h in [(1280,800),(2546,1380)]:
            pg = await b.new_page(viewport={"width":w,"height":h})
            errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
            await pg.goto("http://localhost:8765/"); await pg.wait_for_timeout(1200)
            await pg.evaluate("localStorage.setItem('seedchat.model', JSON.stringify('huihui_ai/Qwen4-abliterated:35b-a3b-UD-Q3_K_XL'))")
            await pg.reload(); await pg.wait_for_timeout(1200)
            fs = await pg.evaluate("[getComputedStyle(document.documentElement).fontSize, getComputedStyle(document.querySelector('h1')).fontSize, getComputedStyle(document.getElementById('input')).fontSize, document.fonts.check('16px \"Geist Variable\"')]")
            print(w, "root/h1/input font:", fs, "errors:", errs)
            await pg.screenshot(path=f"/home/claude/test/v111-{w}.png")
            await pg.fill("#input","Explain a hash map"); await pg.keyboard.press("Enter"); await pg.wait_for_timeout(2600)
            print(w, "reply font:", await pg.evaluate("getComputedStyle(document.querySelector('.msg-ai .body').shadowRoot.querySelector('p')||document.body).fontSize"))
            await pg.screenshot(path=f"/home/claude/test/v111-{w}-chat.png")
            await pg.click("#modelBtn"); await pg.wait_for_timeout(200)
            print(w, "menu inside window:", await pg.evaluate("(()=>{const r=document.getElementById('modelMenu').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight})()"))
            await pg.close()
        await b.close()
asyncio.run(main())
