import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        pg = await b.new_page(viewport={"width":2546,"height":1380}); errs=[]
        pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("http://localhost:8765/"); await pg.wait_for_timeout(1500)
        await pg.evaluate("localStorage.setItem('seedchat.model', JSON.stringify('huihui_ai/Qwen4-abliterated:35b-a3b-UD-Q3_K_XL'))")
        await pg.reload(); await pg.wait_for_timeout(1500)
        await pg.screenshot(path="/home/claude/test/v13-home.png")
        await pg.click("#openModels"); await pg.wait_for_timeout(800)
        print("models title:", await pg.inner_text("#sheetTitle"))
        print("rule:", (await pg.inner_text(".rule")).replace("\n"," | "))
        rows = await pg.eval_on_selector_all(".models .mrow", "els=>els.map(e=>e.innerText.replace(/\\n/g,' | '))")
        for r in rows[:14]: print("  ", r)
        await pg.screenshot(path="/home/claude/test/v13-models.png")
        await pg.click(".seg button:nth-child(2)"); await pg.wait_for_timeout(400)
        rows = await pg.eval_on_selector_all(".models:last-of-type .mrow", "els=>els.map(e=>e.innerText.replace(/\\n/g,' | '))")
        print("abliterated tab rows:", len(rows)); [print("  ", r) for r in rows]
        await pg.screenshot(path="/home/claude/test/v13-abl.png")
        # download one
        await pg.locator(".mrow", has_text="Qwen 3.5 9B").locator("button").click(); await pg.wait_for_timeout(1500)
        print("toast after download:", await pg.inner_text("#toast"))
        await pg.keyboard.press("Escape"); await pg.click("#openSetup"); await pg.wait_for_timeout(800)
        print("setup title:", await pg.inner_text("#sheetTitle"), "| has Download section:", "Recommended" in await pg.inner_text("#sheetBody"))
        print("pill font:", await pg.evaluate("[getComputedStyle(document.getElementById('modelBtn')).fontWeight, getComputedStyle(document.getElementById('modelBtn')).fontSize]"))
        print("errors:", errs)
        await b.close()
asyncio.run(main())
