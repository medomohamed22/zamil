"use strict";
const q = new URLSearchParams(location.search), ar = q.get("lang") === "ar";
document.documentElement.dir = ar ? "rtl" : "ltr";
document.getElementById("t").textContent = ar ? "لا يوجد اتصال بالإنترنت. زميل يحتاج إلى الإنترنت ليفكر." : "You're offline. Zamil needs the internet to think.";
const b = document.getElementById("b");
b.textContent = ar ? "حاول مرة أخرى" : "Try again";
const go = () => location.assign(q.get("to"));
b.onclick = go;
addEventListener("online", go);
