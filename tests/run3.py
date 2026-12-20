import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        pg = await b.new_page(viewport={"width":1280,"height":800}); errs=[]
        pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("http://localhost:8765/"); await pg.wait_for_timeout(1200)
        await pg.fill("#input","first question"); await pg.keyboard.press("Enter"); await pg.wait_for_timeout(2400)
        await pg.fill("#input","second question"); await pg.keyboard.press("Enter"); await pg.wait_for_timeout(2400)
        await pg.locator(".msg-ai").first.locator("text=Side chat").click(); await pg.wait_for_timeout(600)
        print("chats:", (await pg.inner_text("#list")).replace("\n"," / "))
        print("messages in side chat:", await pg.evaluate("document.querySelectorAll('.msg-user,.msg-ai').length"), "| toast:", await pg.inner_text("#toast"))
        await pg.get_by_role("button", name="first question", exact=True).click(); await pg.wait_for_timeout(400)
        print("messages in original:", await pg.evaluate("document.querySelectorAll('.msg-user,.msg-ai').length"))
        print("errors:", errs)
        await b.close()
asyncio.run(main())
