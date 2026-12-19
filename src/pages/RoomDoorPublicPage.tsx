import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Printer } from 'lucide-react';
import { apiFetch } from '../services/api.ts';
import { RoomDoorScheduleSheet, type RoomDoorPayload } from '../components/RoomDoorScheduleModal.tsx';

export function RoomDoorPublicPage() {
  const { kind = 'CLASSROOM', id = '1' } = useParams<{ kind: string; id: string }>();
  const [data, setData] = useState<RoomDoorPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    apiFetch<RoomDoorPayload>(`/api/public/room-door/${kind.toUpperCase()}/${id}`)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load room schedule.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [kind, id]);

  return (
    <div className="min-h-screen bg-[#F5F7FA] p-4 sm:p-6 print:bg-white print:p-0">
      <div className="max-w-5xl mx-auto space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 no-print">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-[#D0D5DD] rounded-md text-[#142B4A] hover:bg-[#F9FAFB]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>SmartTime AI Portal</span>
          </Link>

          <button
            type="button"
            disabled={!data}
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#142B4A] text-white rounded-md hover:bg-[#1E3D66] disabled:opacity-50"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Door Schedule</span>
          </button>
        </div>

        {loading && (
          <div className="bg-white border border-[#E4E7EC] rounded-lg p-8 text-center text-xs text-[#667085]">
            Loading live institutional door schedule...
          </div>
        )}

        {error && (
          <div className="p-4 rounded-lg bg-[#FEF3F2] border border-[#FECDCA] text-xs text-[#B42318]">
            {error}
          </div>
        )}

        {data && <RoomDoorScheduleSheet data={data} />}
      </div>
    </div>
  );
}
