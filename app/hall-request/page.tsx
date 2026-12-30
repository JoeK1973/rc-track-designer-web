import type { Metadata } from "next";
import HallRequestForm from "@/components/HallRequestForm";

export const metadata: Metadata = {
  title: "Request your club's hall | RC Track Designer",
  description: "Send pictures and sizes of your indoor track to have it made for RC Track Designer",
};

export default function HallRequestPage() {
  return <HallRequestForm />;
}
