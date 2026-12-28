import { useEffect, useMemo, useState } from "react";
import { format, isSameDay } from "date-fns";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export const BOOKING_TIME_SLOTS = [
  { value: "10:00", label: "10:00 AM" },
  { value: "11:00", label: "11:00 AM" },
  { value: "12:00", label: "12:00 PM" },
  { value: "13:00", label: "1:00 PM" },
  { value: "14:00", label: "2:00 PM" },
  { value: "15:00", label: "3:00 PM" },
  { value: "16:00", label: "4:00 PM" },
  { value: "17:00", label: "5:00 PM" },
  { value: "18:00", label: "6:00 PM" },
  { value: "19:00", label: "7:00 PM" },
  { value: "20:00", label: "8:00 PM" },
] as const;

export function getBookingTimeLabel(value: string) {
  return BOOKING_TIME_SLOTS.find((slot) => slot.value === value)?.label ?? value;
}

export function isBookingTimeUnavailable(value: string) {
  return value === "10:00";
}

function slotStartOnDate(date: Date, time: string) {
  const [hours, minutes] = time.split(":").map(Number);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), hours, minutes, 0, 0);
}

// 10:00 stays blocked. On today, any slot whose start time is already past is also blocked.
export function isBookingSlotUnavailable(date: Date | null, time: string, now = new Date()) {
  if (!time || isBookingTimeUnavailable(time)) return true;
  if (!date || !isSameDay(date, now)) return false;
  return slotStartOnDate(date, time) < now;
}

function startOfLocalDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

// A date stays bookable for the whole local calendar day. It becomes unavailable
// only after the next day starts at midnight.
export function isBookingDateUnavailable(date: Date) {
  return startOfLocalDay(date) < startOfLocalDay(new Date());
}

export function getAvailableBookingDates(daysAhead = 60) {
  const dates: Date[] = [];
  const start = startOfLocalDay(new Date());
  for (let i = 0; i < daysAhead; i += 1) {
    const date = new Date(start);
    date.setDate(start.getDate() + i);
    if (!isBookingDateUnavailable(date)) dates.push(date);
  }
  return dates;
}

interface SlotPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedDate: Date | null;
  selectedTime: string;
  onConfirm: (date: Date, time: string) => void;
}

export default function SlotPickerDialog({
  open,
  onOpenChange,
  selectedDate,
  selectedTime,
  onConfirm,
}: SlotPickerDialogProps) {
  const availableDates = useMemo(() => getAvailableBookingDates(), [open]);
  const [draftDate, setDraftDate] = useState<Date | null>(selectedDate);
  const [draftTime, setDraftTime] = useState(selectedTime);

  useEffect(() => {
    if (!open) return;
    const nextDate =
      selectedDate && availableDates.some((date) => isSameDay(date, selectedDate))
        ? selectedDate
        : availableDates[0] ?? null;
    setDraftDate(nextDate);
    setDraftTime(nextDate && selectedTime && !isBookingSlotUnavailable(nextDate, selectedTime) ? selectedTime : "");
  }, [open, selectedDate, selectedTime, availableDates]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent overlayClassName="z-[60]" className="z-[60] max-h-[90vh] w-[calc(100vw-1.5rem)] max-w-lg overflow-x-hidden overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Select your slot</DialogTitle>
          <DialogDescription>Choose a date and start time for your service</DialogDescription>
        </DialogHeader>

        <div className="min-w-0 space-y-5">
          <div className="flex w-full min-w-0 gap-2 overflow-x-auto pb-1">
            {availableDates.map((date) => {
              const selected = !!draftDate && isSameDay(draftDate, date);
              const today = isSameDay(date, new Date());
              return (
                <button
                  key={date.toISOString()}
                  type="button"
                  onClick={() => setDraftDate(date)}
                  className={cn(
                    "flex h-[4.5rem] w-16 shrink-0 flex-col items-center justify-center rounded-xl border text-sm transition",
                    selected
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-background text-foreground hover:border-primary/40"
                  )}
                >
                  <span className="text-xs text-muted-foreground">{today ? "Today" : format(date, "EEE")}</span>
                  <span className="text-lg font-semibold leading-none">{format(date, "d")}</span>
                  <span className="text-[10px] uppercase tracking-wide text-muted-foreground">{format(date, "MMM")}</span>
                </button>
              );
            })}
          </div>

          <div className="space-y-3">
            <h3 className="text-base font-semibold">Select start time of service</h3>
            <div className="grid w-full min-w-0 grid-cols-3 gap-2">
              {BOOKING_TIME_SLOTS.map((slot) => {
                const unavailable = isBookingSlotUnavailable(draftDate, slot.value);
                const selected = !unavailable && draftTime === slot.value;
                return (
                  <button
                    key={slot.value}
                    type="button"
                    disabled={unavailable}
                    onClick={() => {
                      if (unavailable) return;
                      setDraftTime(slot.value);
                    }}
                    className={cn(
                      "flex min-h-[3.5rem] min-w-0 flex-col items-center justify-center rounded-xl border px-2 py-2 text-sm font-medium transition",
                      unavailable
                        ? "cursor-not-allowed border-border bg-muted text-muted-foreground opacity-70"
                        : selected
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-background hover:border-primary/40"
                    )}
                  >
                    <span>{slot.label}</span>
                    {isBookingTimeUnavailable(slot.value) && (
                      <span className="text-[10px] font-normal leading-tight">Already Booked</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <Button
            className="w-full"
            disabled={!draftDate || !draftTime || isBookingSlotUnavailable(draftDate, draftTime)}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              if (!draftDate || !draftTime || isBookingSlotUnavailable(draftDate, draftTime)) return;
              onConfirm(draftDate, draftTime);
              // Close after the click finishes so the tap cannot fall through to Select Slot.
              window.setTimeout(() => onOpenChange(false), 0);
            }}
          >
            Confirm slot
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
