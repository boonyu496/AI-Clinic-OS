async (page) => {
  await page.evaluate(()=>{
    window.__aci0360States=[];
    const record=()=>{const text=document.querySelector(".h5-status-pill")?.textContent?.trim();if(text&&window.__aci0360States.at(-1)!==text)window.__aci0360States.push(text);};
    new MutationObserver(record).observe(document.body,{subtree:true,childList:true,characterData:true});record();
  });
  return "Recording status observer installed for synthetic STOP review";
}
