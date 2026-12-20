import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        pg = await b.new_page(viewport={"width":2546,"height":1380}); errs=[]
        pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("http://localhost:8765/"); await pg.wait_for_timeout(1200)
        await pg.evaluate("localStorage.setItem('seedchat.model', JSON.stringify('huihui_ai/Qwen4-abliterated:35b-a3b-UD-Q3_K_XL'))")
        await pg.reload(); await pg.wait_for_timeout(1200); await pg.click("#newChat"); await pg.wait_for_timeout(300)
        y0 = await pg.evaluate("document.getElementById('composer').getBoundingClientRect().top")
        await pg.screenshot(path="/home/claude/test/v15b-empty.png")
        await pg.fill("#input","How do I print in JavaScript?"); await pg.keyboard.press("Enter")
        await pg.wait_for_timeout(900)
        y1 = await pg.evaluate("document.getElementById('composer').getBoundingClientRect().top")
        await pg.screenshot(path="/home/claude/test/v15b-thinking.png")
        await pg.wait_for_timeout(3200); await pg.screenshot(path="/home/claude/test/v15b-done.png")
        print("composer top before/after send:", round(y0), round(y1), "| errors:", errs)
        await b.close()
asyncio.run(main())
