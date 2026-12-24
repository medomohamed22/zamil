"use strict";
const $ = (id) => document.getElementById(id);
window.approval.onShow((d) => {
  document.documentElement.dir = d.rtl ? "rtl" : "ltr";
  document.body.className = d.danger ? "danger" : "";
  for (const k of ["title", "count", "note", "yes", "no", "all"]) $(k).textContent = d[k];
  $("all").hidden = !d.all;
  for (const l of d.lines) {
    const li = document.createElement("li");
    li.dir = "auto";
    li.textContent = l;
    $("list").append(li);
  }
  $("no").focus();
  // A moment to read: a click meant for the window below can't land here.
  setTimeout(() => { $("yes").disabled = $("all").disabled = false; }, 700);
});
for (const k of ["yes", "no", "all"]) $(k).onclick = () => window.approval.answer(k);
addEventListener("keydown", (e) => e.key === "Escape" && window.approval.answer("no"));
