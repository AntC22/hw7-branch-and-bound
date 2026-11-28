// The solver uses Unicode subscripts in plain-text messages and accessible
// names. Give the same indices an explicit baseline in HTML and SVG.
function format(text, variableMarkup) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replace(/x([₀-₉]+)/gu, (_, digits) => {
      const index = Array.from(digits, digit => "₀₁₂₃₄₅₆₇₈₉".indexOf(digit)).join("");
      return variableMarkup(index);
    });
}

export const mathHTML = text => format(text, index =>
  `<span class="indexed-variable">x<sub>${index}</sub></span>`
);

export const mathSVG = text => format(text, index =>
  `x<tspan baseline-shift="-30%" font-size="72%">${index}</tspan>`
);
