const fs = require("node:fs");
const path = require("node:path");
const groups = [["Monthly orders", "table", ["January", "February", "March", "April", "May"]], ["Document editor", "toolbar", ["Save", "Undo", "Export", "Insert row", "Align center"]], ["File actions", "menu", ["Rename", "Duplicate", "Archive", "Move", "Print"]], ["Account details", "form", ["Display name", "Email", "Department", "Time zone", "Language"]], ["Project overview", "tabs", ["Summary", "Timeline", "Revenue", "Activity", "Members"]]];
function page(title, kind, labels, variant, dark) {
  const controls = labels.map((label, i) => {
    if (kind === "table") return '<tr><td id="c' + i + '">' + label + '</td><td>' + (21 + i * 7) + '</td><td>' + (1050 + i * 350) + '</td></tr>';
    if (kind === "form") return '<label>' + label + '<input id="c' + i + '" value="' + ["Terry", "terry@example.org", "Operations", "UTC", "English"][i] + '"></label>';
    return '<button id="c' + i + '">' + label + '</button>';
  }).join("");
  const body = kind === "table" ? '<table><tr><th>Month</th><th>Orders</th><th>Revenue</th></tr>' + controls + '</table>' : controls;
  return `<style>*{box-sizing:border-box}body{margin:0;font:18px Arial;color:${dark ? "#ebedf1" : "#17202c"};background:${dark ? "#202633" : "#f4f6fa"}}header{background:#293d57;color:white;padding:12px 32px}aside{float:left;width:194px;height:640px;background:${dark ? "#303849" : "#dfe5ee"};padding:28px;line-height:2.4}main{margin-left:${228 + variant * 34}px;padding-top:${24 + variant * 44}px}section{padding:18px;background:${dark ? "#333e50" : "white"};display:inline-block;border:1px solid #8994a1}button,input{font:inherit;background:transparent;color:inherit;border:1px solid #8994a1;padding:8px 15px;margin:2px}.menu button,label{display:block;text-align:left}.menu button{width:210px}label{margin:5px}input{margin-left:14px}table{border-collapse:collapse}td,th{padding:9px 30px;text-align:left;border:1px solid #8994a1}</style><header>Workspace / Operations</header><aside>Home<br>Projects<br>Reports<br>Settings</aside><main><h1>${title}</h1><section class="${kind}">${body}</section></main>`;
}
for (const [group, [title, kind, labels]] of groups.entries()) {
  for (let variant = 0; variant < 3; variant++) {
    const target = (variant * 2 + group) % labels.length;
    const dark = (group + variant) % 2 === 1;
    const stem = path.join(process.argv[2], String(group * 3 + variant));
    fs.writeFileSync(stem + ".html", page(title, kind, labels, variant, dark));
    fs.writeFileSync(stem + ".json", JSON.stringify({
      kind,
      target: labels[target],
      dark,
      selector: "#c" + target
    }));
  }
}
