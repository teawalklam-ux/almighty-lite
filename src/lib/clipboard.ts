export async function copyText(text: string) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // 页面未聚焦或剪贴板权限被拒绝时，继续用选区复制。
    }
  }
  // NAS is commonly served over plain LAN HTTP where Clipboard API is absent.
  const field = document.createElement("textarea");
  const previous = document.activeElement as HTMLElement | null;
  field.value = text;
  field.style.cssText = "position:fixed;left:-9999px;top:0";
  document.body.appendChild(field);
  field.select();
  const copied = document.execCommand("copy");
  field.remove();
  previous?.focus();
  if (!copied) throw new Error("浏览器禁止自动复制，请选中结果后按 Ctrl+C。");
}
