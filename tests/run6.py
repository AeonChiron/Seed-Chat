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
        await pg.click("#newChat")
        await pg.fill("#input","How do I print in JavaScript?"); await pg.keyboard.press("Enter")
        await pg.wait_for_timeout(250); await pg.screenshot(path="/home/claude/test/v15-waiting.png")
        await pg.wait_for_timeout(900); await pg.screenshot(path="/home/claude/test/v15-thinking.png")
        print("live preview:", await pg.inner_text(".msg-ai .ai-live"))
        await pg.wait_for_timeout(2800); await pg.screenshot(path="/home/claude/test/v15-done.png")
        print("head:", await pg.inner_text(".msg-ai .ai-head"), "| toggle:", await pg.inner_text(".msg-ai .steps-toggle"))
        print("code copy buttons:", await pg.evaluate("document.querySelector('.msg-ai .body').shadowRoot.querySelectorAll('.code button').length"))
        print("meta:", (await pg.inner_text(".msg-ai .meta")).replace("\n"," | "))
        # edit
        await pg.hover(".u-row"); await pg.click(".u-row >> text=Edit"); await pg.wait_for_timeout(200)
        print("edit chip visible:", await pg.is_visible("#editChip"), "| input:", await pg.input_value("#input"))
        await pg.fill("#input","How do I print in Python?"); await pg.keyboard.press("Enter"); await pg.wait_for_timeout(3800)
        print("messages after edit:", await pg.eval_on_selector_all(".msg-user", "e=>e.map(x=>x.innerText)"), "| ai count:", await pg.evaluate("document.querySelectorAll('.msg-ai').length"))
        print("sidebar foot inside window:", await pg.evaluate("document.getElementById('quitApp').getBoundingClientRect().bottom <= innerHeight"))
        print("errors:", errs)
        await b.close()
asyncio.run(main())
