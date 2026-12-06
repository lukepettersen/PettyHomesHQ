"use client";

import { useEffect } from "react";
import { flushErrorReports } from "./errorQueue";

/** Sends any error reports saved while the connection was down (Admin → Problems). */
export default function ErrorReportFlush() {
  useEffect(() => { const t = setTimeout(() => void flushErrorReports(), 3000); return () => clearTimeout(t); }, []);
  return null;
}
