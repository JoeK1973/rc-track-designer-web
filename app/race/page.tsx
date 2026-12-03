import RaceRoom from "@/components/RaceRoom";

export default async function RacePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const room = (await searchParams).room;
  return <RaceRoom room={typeof room === "string" ? room : ""} />;
}
