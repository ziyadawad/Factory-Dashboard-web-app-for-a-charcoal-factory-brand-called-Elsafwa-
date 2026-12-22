// الحفظ مش مثبت تحت: بعد الحفظ بنروح لزراير الطباعة، ولو الحفظ ناقصه حاجة بنروح للخانة الناقصة وننورها شوية
// The save block isn't pinned: after a save we scroll to the print buttons; a blocked save scrolls to the missing field and
// lights it up briefly

// خانة ناقصة: في نص الشاشة + إطار برتقالي بينبض مرتين - a missing field: centred + an orange ring that pulses twice
export function showMissing(el: Element | null | undefined) {
  if (!(el instanceof HTMLElement)) return;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.classList.remove("rep-need");
  void el.offsetWidth; // يعيد الحركة لو اتضغط تاني - restarts the animation on a second tap
  el.classList.add("rep-need");
  window.setTimeout(() => el.classList.remove("rep-need"), 1700);
}

// زراير الحفظ / الطباعة: آخرها فوق شريط التابات (scroll-margin) - the save / print block: its end above the tab bar
export function showActions(el: Element | null | undefined) {
  if (!(el instanceof HTMLElement)) return;
  // بعد ما React يرسم "✅ اتحفظت" - after React paints "✅ saved"
  window.requestAnimationFrame(() => el.scrollIntoView({ behavior: "smooth", block: "end" }));
}
