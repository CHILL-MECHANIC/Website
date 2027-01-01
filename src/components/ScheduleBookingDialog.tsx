import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { MapPin, LocateFixed } from "lucide-react";
import LocationFindingLoader from "@/components/LocationFindingLoader";
import SlotPickerDialog, { getBookingTimeLabel, isBookingSlotUnavailable } from "@/components/SlotPickerDialog";
import { useAuth } from "@/contexts/AuthContext";
import { format } from "date-fns";
import { getCurrentAddress } from "@/hooks/useCustomerLocation";

const getApiBaseUrl = (): string => {
  if (typeof window !== "undefined") {
    const hostname = window.location.hostname;
    if (hostname !== "localhost" && hostname !== "127.0.0.1") {
      return "";
    }
  }
  return "http://localhost:3001";
};

interface ProfileAddress {
  address: string;
  city: string;
  state: string;
  pincode: string;
}

interface ManualAddress {
  flatNo: string;
  buildingName: string;
  streetArea: string;
  landmark: string;
  pincode: string;
}

export const hasUsableProfileAddress = (p: ProfileAddress | null): boolean =>
  !!(p?.address || p?.pincode);

const normalizeName = (value: string) => value.trim().replace(/\s+/g, " ");

export const validateCustomerName = (value: string): string => {
  const name = normalizeName(value);
  if (!name) return "Please enter your first name";
  if (name.length > 100) return "Name must be 100 characters or less";
  // First name is required. A last name is optional, so "Rahul" is enough.
  if (!/^[\p{L}][\p{L} .'-]*$/u.test(name)) return "Name can only contain letters, spaces, dots, apostrophes and hyphens";
  return "";
};

export const buildServiceAddress = (
  usingProfile: boolean,
  profileAddress: ProfileAddress | null,
  manual: ManualAddress
): string => {
  const parts = usingProfile && profileAddress
    ? [
        profileAddress.address,
        profileAddress.city,
        profileAddress.state,
        profileAddress.pincode ? `Pincode: ${profileAddress.pincode}` : ""
      ]
    : [
        manual.flatNo ? `Flat/Apt: ${manual.flatNo}` : "",
        manual.buildingName,
        manual.streetArea,
        manual.landmark ? `Landmark: ${manual.landmark}` : "",
        manual.pincode ? `Pincode: ${manual.pincode}` : ""
      ];
  return parts.filter(Boolean).join(", ");
};

interface ScheduleBookingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function ScheduleBookingDialog({ open, onOpenChange }: ScheduleBookingDialogProps) {
  const navigate = useNavigate();
  const { profile, isAuthenticated, refreshProfile } = useAuth();

  const [bookingDetails, setBookingDetails] = useState({
    date: null as Date | null,
    time: "",
    instructions: ""
  });
  const [customerName, setCustomerName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [savingName, setSavingName] = useState(false);
  const [nameSaveError, setNameSaveError] = useState("");
  const [useProfileAddress, setUseProfileAddress] = useState(true);
  const [serviceAddress, setServiceAddress] = useState({
    flatNo: "",
    buildingName: "",
    streetArea: "",
    landmark: "",
    pincode: ""
  });
  const [profileAddress, setProfileAddress] = useState<ProfileAddress | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationNote, setLocationNote] = useState("");
  const [showSlotPicker, setShowSlotPicker] = useState(false);
  const [showAuthPrompt, setShowAuthPrompt] = useState(false);

  const fillCurrentLocation = async () => {
    setLocating(true);
    setLocationNote("");
    try {
      const { street, pincode } = await getCurrentAddress();
      setUseProfileAddress(false);
      setServiceAddress(prev => ({ ...prev, streetArea: street, pincode: pincode || prev.pincode }));
      setLocationNote("Address filled in. Please check it and add your flat number.");
    } catch (error) {
      setLocationNote(error instanceof Error ? error.message : "Couldn't get your location.");
    } finally {
      setLocating(false);
    }
  };

  const hasProfileAddress = hasUsableProfileAddress(profileAddress);
  const usingProfile = useProfileAddress && hasProfileAddress;
  const nameError = validateCustomerName(customerName);

  const applyProfileName = (fullName?: string | null) => {
    const saved = normalizeName(fullName || "");
    if (!saved) return;
    setCustomerName(prev => prev.trim() ? prev : saved);
  };

  useEffect(() => {
    const fetchProfileAddress = async () => {
      if (!isAuthenticated) return;

      const token = localStorage.getItem("auth_token");
      if (!token) return;

      try {
        const apiBase = getApiBaseUrl();
        const response = await fetch(`${apiBase}/api/profile`, {
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json"
          }
        });

        if (response.ok) {
          const result = await response.json();
          if (result.success && result.profile) {
            applyProfileName(result.profile.fullName);
            setProfileAddress({
              address: result.profile.addressLine1 || "",
              city: result.profile.city || "",
              state: result.profile.state || "",
              pincode: result.profile.pincode || ""
            });
          }
        }
      } catch (error) {
        console.error("Error fetching profile address:", error);
      }
    };

    fetchProfileAddress();
  }, [isAuthenticated]);

  useEffect(() => {
    applyProfileName(profile?.fullName);
  }, [profile?.fullName]);

  const saveCustomerName = async (name: string) => {
    const token = localStorage.getItem("auth_token");
    if (!token) throw new Error("Please sign in to continue with your booking.");
    const response = await fetch(`${getApiBaseUrl()}/api/profile`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ fullName: name })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) {
      throw new Error(result.message || "Could not save your name. Please try again.");
    }
    await refreshProfile();
  };

  const handleScheduleBooking = async () => {
    setNameTouched(true);
    setNameSaveError("");
    if (nameError) return;

    if (!bookingDetails.date || !bookingDetails.time || isBookingSlotUnavailable(bookingDetails.date, bookingDetails.time)) {
      return;
    }

    if (!profile) {
      onOpenChange(false);
      setShowAuthPrompt(true);
      return;
    }

    if (!usingProfile) {
      if (!serviceAddress.streetArea || !serviceAddress.pincode) {
        return;
      }
    }

    const name = normalizeName(customerName);
    if (name !== normalizeName(profile.fullName || "")) {
      setSavingName(true);
      try {
        await saveCustomerName(name);
      } catch (error) {
        setNameSaveError(error instanceof Error ? error.message : "Could not save your name. Please try again.");
        return;
      } finally {
        setSavingName(false);
      }
    }

    navigate("/payment", {
      state: {
        bookingData: {
          date: format(bookingDetails.date, "yyyy-MM-dd"),
          time: bookingDetails.time,
          instructions: bookingDetails.instructions,
          customerName: name,
          serviceAddress: buildServiceAddress(usingProfile, profileAddress, serviceAddress)
        }
      }
    });
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Schedule Your Service</DialogTitle>
            <DialogDescription>Choose your preferred date, time slot and service address</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Slots</Label>
              <Button
                type="button"
                className="w-full"
                onClick={() => setShowSlotPicker(true)}
              >
                {bookingDetails.date && bookingDetails.time
                  ? `${format(bookingDetails.date, "EEE, d MMM")} · ${getBookingTimeLabel(bookingDetails.time)}`
                  : "Select Slot"}
              </Button>
            </div>

            <div className="space-y-2 pt-2 border-t">
              <Label htmlFor="booking-customer-name">Name *</Label>
              <Input
                id="booking-customer-name"
                autoComplete="given-name"
                placeholder="Enter your first name"
                value={customerName}
                aria-invalid={!!((nameTouched && nameError) || nameSaveError)}
                aria-describedby={(nameTouched && nameError) || nameSaveError ? "booking-customer-name-error" : undefined}
                onChange={(e) => {
                  setCustomerName(e.target.value);
                  setNameSaveError("");
                }}
                onBlur={() => {
                  setNameTouched(true);
                  setCustomerName(normalizeName(customerName));
                }}
              />
              {((nameTouched && nameError) || nameSaveError) && (
                <p id="booking-customer-name-error" role="alert" className="text-xs text-red-600">
                  {nameSaveError || nameError}
                </p>
              )}
            </div>

            <div className="space-y-3 pt-2 border-t">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  <MapPin className="h-4 w-4 shrink-0 text-primary" />
                  <Label className="text-base font-semibold">Service Address</Label>
                </div>
                {!locating && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 shrink-0 rounded-full border-primary/25 bg-primary/5 px-3 text-xs font-medium text-primary shadow-none hover:bg-primary/10 hover:text-primary"
                    onClick={fillCurrentLocation}
                  >
                    <LocateFixed className="h-3.5 w-3.5" />
                    Use current location
                  </Button>
                )}
              </div>

              {locating && <LocationFindingLoader />}
              {locationNote && <p role="status" className="text-xs text-muted-foreground">{locationNote}</p>}

              {hasProfileAddress && (
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="useProfileAddress"
                    checked={useProfileAddress}
                    onCheckedChange={(checked) => setUseProfileAddress(checked as boolean)}
                  />
                  <label
                    htmlFor="useProfileAddress"
                    className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                  >
                    Same as my profile address
                  </label>
                </div>
              )}

              {usingProfile && profileAddress ? (
                <div className="p-3 bg-muted/50 rounded-lg">
                  <p className="text-sm text-muted-foreground">
                    {profileAddress.address && <span>{profileAddress.address}</span>}
                    {profileAddress.city && <span>, {profileAddress.city}</span>}
                    {profileAddress.state && <span>, {profileAddress.state}</span>}
                    {profileAddress.pincode && <span> - {profileAddress.pincode}</span>}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label htmlFor="flatNo" className="text-xs">Flat/Apt No.</Label>
                      <Input
                        id="flatNo"
                        placeholder="e.g. A-101"
                        value={serviceAddress.flatNo}
                        onChange={(e) => setServiceAddress({ ...serviceAddress, flatNo: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="buildingName" className="text-xs">Building Name</Label>
                      <Input
                        id="buildingName"
                        placeholder="e.g. Sunshine Towers"
                        value={serviceAddress.buildingName}
                        onChange={(e) => setServiceAddress({ ...serviceAddress, buildingName: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="streetArea" className="text-xs">Street/Area *</Label>
                    <Input
                      id="streetArea"
                      placeholder="e.g. MG Road, Koramangala"
                      value={serviceAddress.streetArea}
                      onChange={(e) => setServiceAddress({ ...serviceAddress, streetArea: e.target.value })}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label htmlFor="landmark" className="text-xs">Landmark</Label>
                      <Input
                        id="landmark"
                        placeholder="e.g. Near XYZ Mall"
                        value={serviceAddress.landmark}
                        onChange={(e) => setServiceAddress({ ...serviceAddress, landmark: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="pincode" className="text-xs">Pincode *</Label>
                      <Input
                        id="pincode"
                        placeholder="e.g. 560001"
                        value={serviceAddress.pincode}
                        onChange={(e) => setServiceAddress({ ...serviceAddress, pincode: e.target.value })}
                        maxLength={6}
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <Label>Special Instructions (Optional)</Label>
              <Textarea
                placeholder="Any special instructions for the technician..."
                value={bookingDetails.instructions}
                onChange={(e) => setBookingDetails({ ...bookingDetails, instructions: e.target.value })}
              />
            </div>

            <div className="flex space-x-2 pt-4">
              <Button
                className="flex-1"
                onClick={handleScheduleBooking}
                disabled={
                  savingName ||
                  !bookingDetails.date ||
                  !bookingDetails.time ||
                  isBookingSlotUnavailable(bookingDetails.date, bookingDetails.time) ||
                  (!usingProfile && (!serviceAddress.streetArea || !serviceAddress.pincode))
                }
              >
                {savingName ? "Saving..." : "Continue"}
              </Button>
              <Button
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <SlotPickerDialog
        open={showSlotPicker}
        onOpenChange={setShowSlotPicker}
        selectedDate={bookingDetails.date}
        selectedTime={bookingDetails.time}
        onConfirm={(date, time) => setBookingDetails({ ...bookingDetails, date, time })}
      />

      <Dialog open={showAuthPrompt} onOpenChange={setShowAuthPrompt}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Sign in required</DialogTitle>
            <DialogDescription>Please sign in to continue with your booking</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-muted-foreground">
              Please sign in or create an account to continue with your booking.
            </p>
            <div className="flex flex-col space-y-2">
              <Button
                onClick={() => {
                  setShowAuthPrompt(false);
                  navigate("/auth");
                }}
              >
                Sign In / Sign Up
              </Button>
              <Button
                variant="outline"
                onClick={() => setShowAuthPrompt(false)}
              >
                Cancel
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
