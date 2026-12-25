import { useEffect, useState } from "react";

export function useObjectUrl(source: Blob | File | null) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!source) {
      setUrl("");
      return;
    }
    const nextUrl = URL.createObjectURL(source);
    setUrl(nextUrl);
    return () => {
      URL.revokeObjectURL(nextUrl);
    };
  }, [source]);
  return url;
}
