import { ImageResponse } from "next/og";
import { StubMark } from "@/components/StubMark";

export const size = { width: 32, height: 32 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(<StubMark size={32} />, { ...size });
}
