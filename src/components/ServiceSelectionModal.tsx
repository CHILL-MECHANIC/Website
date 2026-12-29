import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { CalendarIcon, Minus, Plus } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { useCart } from "@/contexts/CartContext";
import ScheduleBookingDialog from "@/components/ScheduleBookingDialog";

interface ServiceOption {
  id: string;
  name: string;
  description: string[];
  price: number;
}

interface ServiceSelectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  serviceType: string;
}

const serviceOptions: { [key: string]: ServiceOption[] } = {
  ac: [
    {
      id: "ac-full",
      name: "AC not cooling/less cooling",
      description: ["Complete diagnostic inspection", "Cooling system check", "Thermostat calibration"],
      price: 249,
    },
    {
      id: "ac-foam-1",
      name: "Foam Power Jet Service - 1 AC",
      description: ["Foam jet deep cleaning of indoor unit", "Filter cleaning and sanitization", "Outdoor unit cleaning", "Cooling performance check", "Drainage system cleaning"],
      price: 599,
    },
    {
      id: "ac-foam-2",
      name: "Foam Power Jet Service - 2 AC",
      description: ["Foam jet deep cleaning of 2 indoor units", "Filter cleaning and sanitization for both units", "Outdoor unit cleaning for both", "Cooling performance check", "Drainage system cleaning"],
      price: 1149,
    },
    {
      id: "ac-foam-3",
      name: "Foam Power Jet Service - 3 AC",
      description: ["Foam jet deep cleaning of 3 indoor units", "Filter cleaning and sanitization for all units", "Outdoor unit cleaning for all", "Cooling performance check", "Drainage system cleaning"],
      price: 1649,
    },
    {
      id: "ac-foam-4",
      name: "Foam Power Jet Service - 4 AC",
      description: ["Foam jet deep cleaning of 4 indoor units", "Filter cleaning and sanitization for all units", "Outdoor unit cleaning for all", "Cooling performance check", "Drainage system cleaning"],
      price: 2199,
    },
    {
      id: "ac-foam-5",
      name: "Foam Power Jet Service - 5 AC",
      description: ["Foam jet deep cleaning of 5 indoor units", "Filter cleaning and sanitization for all units", "Outdoor unit cleaning for all", "Cooling performance check", "Drainage system cleaning"],
      price: 2499,
    },
    {
      id: "ac-power-jet-1",
      name: "Power Jet Service - 1 AC",
      description: ["Power jet cleaning of indoor unit", "Filter cleaning", "Outdoor unit cleaning", "Cooling performance check", "Drainage system cleaning"],
      price: 499,
    },
    {
      id: "ac-power-jet-2",
      name: "Power Jet Service - 2 AC",
      description: ["Power jet cleaning of 2 indoor units", "Filter cleaning for both units", "Outdoor unit cleaning for both", "Cooling performance check", "Drainage system cleaning"],
      price: 949,
    },
    {
      id: "ac-power-jet-3",
      name: "Power Jet Service - 3 AC",
      description: ["Power jet cleaning of 3 indoor units", "Filter cleaning for all units", "Outdoor unit cleaning for all", "Cooling performance check", "Drainage system cleaning"],
      price: 1349,
    },
    {
      id: "ac-power-jet-4",
      name: "Power Jet Service - 4 AC",
      description: ["Power jet cleaning of 4 indoor units", "Filter cleaning for all units", "Outdoor unit cleaning for all", "Cooling performance check", "Drainage system cleaning"],
      price: 1799,
    },
    {
      id: "ac-gas-refill",
      name: "Gas Refill & Check Up",
      description: ["Gas leak detection", "Complete gas refill", "Pressure testing", "System performance check"],
      price: 1999,
    },
    {
      id: "ac-split-installation",
      name: "Split AC Installation",
      description: ["Copper pipe connection (up to 3 meters)", "Electrical wiring and connection", "Indoor and outdoor unit mounting", "Vacuum testing", "Complete commissioning"],
      price: 1499,
    },
    {
      id: "ac-split-uninstall",
      name: "Split AC Uninstallation",
      description: ["Gas recovery and storage", "Pipe disconnection", "Indoor and outdoor unit removal", "Electrical disconnection"],
      price: 799,
    },
    {
      id: "ac-window-installation",
      name: "Window AC Installation",
      description: ["Window bracket installation", "AC unit mounting and leveling", "Weatherproofing and sealing", "Electrical connection", "Performance testing"],
      price: 699,
    },
    {
      id: "ac-window-uninstall",
      name: "Window AC Uninstallation",
      description: ["Electrical disconnection", "Careful unit removal", "Bracket removal", "Basic window cleaning"],
      price: 499,
    },
  ],
  refrigerator: [
    {
      id: "fridge-full",
      name: "Check Up - Single Door",
      description: ["Complete diagnostic inspection", "Cooling system check", "Thermostat calibration"],
      price: 249,
    },
    {
      id: "fridge-repair",
      name: "Check Up - Double Door",
      description: ["Complete diagnostic inspection", "Cooling system check", "Thermostat calibration"],
      price: 249,
    },
    {
      id: "fridge-double-door-service",
      name: "Double Door Service",
      description: ["Service for double door refrigerators."],
      price: 1499,
    },
  ],
  ro: [
    {
      id: "ro-service",
      name: "Water Purifier Full Service",
      description: ["Complete diagnostic inspection", "Filter replacement", "Membrane cleaning", "TDS check", "Water quality assessment", "Leakage detection", "System cleaning"],
      price: 3799,
    },
    {
      id: "ro-installation",
      name: "Water Purifier Installation",
      description: ["Complete installation", "Water quality test", "Setup and demonstration"],
      price: 349,
    },
  ],
  geyser: [
    {
      id: "geyser-service",
      name: "Check Up - Geyser",
      description: ["Complete diagnostic inspection", "Heating element inspection", "Thermostat testing", "Safety valve check", "Electrical connection inspection", "Temperature testing", "Leakage detection"],
      price: 249,
    },
    {
      id: "geyser-installation",
      name: "Geyser Installation",
      description: ["Complete Installation", "Pipe Fitting", "Safety Check"],
      price: 399,
    },
  ],
  "washing-machine": [
    {
      id: "wm-service",
      name: "Checkup - AM Top Load",
      description: ["Complete diagnostic inspection", "Drum and agitator check", "Motor and belt inspection", "Control panel testing", "Drain system check", "Water inlet valve test"],
      price: 249,
    },
    {
      id: "wm-repair",
      name: "Checkup - AM Front Load",
      description: ["Complete diagnostic inspection", "Drum and door seal check", "Motor and suspension inspection", "Control panel testing", "Drain pump check", "Water inlet system test"],
      price: 249,
    },
  ],
  microwave: [
    {
      id: "microwave-service",
      name: "Check Up - Microwave",
      description: ["Complete diagnostic inspection", "Magnetron functionality check", "Turntable Check"],
      price: 249,
    },
  ],
  "water-dispenser": [
    {
      id: "wd-checkup",
      name: "Check Up - Water Dispenser",
      description: ["Complete diagnostic inspection", "Cooling system check", "Heating element inspection", "Temperature control verification", "System functionality test"],
      price: 249,
    },
  ],
  "deep-freezer": [
    {
      id: "df-checkup",
      name: "Check Up - Deep Freezer",
      description: ["Complete diagnostic inspection", "Temperature check", "Cooling system assessment", "Compressor functionality test", "Overall system health assessment"],
      price: 249,
    },
    {
      id: "df-service",
      name: "Deep Freezer Service",
      description: ["Service for deep freezers."],
      price: 1499,
    },
  ],
};

export default function ServiceSelectionModal({
  isOpen,
  onClose,
  serviceType,
}: ServiceSelectionModalProps) {
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const navigate = useNavigate();
  const { cartItems, addToCart, updateQuantity, getCartTotal } = useCart();
  
  const options = serviceOptions[serviceType] || [];
  const quantityOf = (id: string) => cartItems.find(item => item.id === id)?.quantity ?? 0;

  const handleOtherServicesClick = () => {
    onClose();
    navigate("/");
    // Scroll to services section after navigation
    setTimeout(() => {
      const servicesSection = document.querySelector('[data-services-section]');
      if (servicesSection) {
        servicesSection.scrollIntoView({ behavior: 'smooth' });
      }
    }, 100);
  };

  const handleServiceCategoryClick = (category: string) => {
    onClose();
    navigate(`/services/${category}/gurgaon`);
  };

  const addOne = (service: ServiceOption) => addToCart([service]);
  const removeOne = (id: string) => updateQuantity(id, quantityOf(id) - 1);

  const openQuickCheckout = () => {
    onClose();
    setScheduleOpen(true);
  };

  const handleContinue = () => {
    onClose();
    navigate("/cart");
  };

  return (
    <>
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-md max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Select Service</DialogTitle>
          <DialogDescription>Choose the services you need</DialogDescription>
        </DialogHeader>
        
        <div className="space-y-4 py-4">
          {options.map((service) => {
            const quantity = quantityOf(service.id);
            
            return (
              <div key={service.id} className="border rounded-lg p-4">
                <div>
                  <div className="flex-1">
                    <h4 className="font-medium">{service.name}</h4>
                    <ul className="text-sm text-muted-foreground mt-1 space-y-1">
                      {service.description.map((desc, index) => (
                        <li key={index}>{desc}</li>
                      ))}
                    </ul>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-sm text-muted-foreground">Total Price incl. taxes </span>
                        <span className="font-bold text-lg">₹{service.price}</span>
                      </div>
                      {quantity === 0 ? (
                        <Button type="button" variant="outline" size="sm" className="w-28" onClick={() => addOne(service)} aria-label={`Add ${service.name}`}>
                          <Plus className="mr-1 h-4 w-4" />Add
                        </Button>
                      ) : (
                        <div className="flex w-28 items-center justify-between">
                          <Button type="button" variant="outline" size="icon" className="h-9 w-9" onClick={() => removeOne(service.id)} aria-label={`Remove one ${service.name}`}>
                            <Minus className="h-4 w-4" />
                          </Button>
                          <span className="font-medium tabular-nums" aria-live="polite">{quantity}</span>
                          <Button type="button" variant="outline" size="icon" className="h-9 w-9" onClick={() => addOne(service)} aria-label={`Add one more ${service.name}`}>
                            <Plus className="h-4 w-4" />
                          </Button>
                        </div>
                      )}
                    </div>
                    {quantity > 0 && (
                      <Button type="button" variant="outline" size="sm" className="mt-3 w-full" onClick={openQuickCheckout}>
                        <CalendarIcon className="h-4 w-4" />
                        Quick Checkout
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          
          <div className="p-4 border rounded-lg bg-muted/20">
            <div className="text-center mb-3">
              <span className="text-sm font-medium text-muted-foreground">Browse Other Services</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button 
                variant="outline" 
                size="sm" 
                onClick={() => handleServiceCategoryClick('ac')}
                className="text-xs"
              >
                AC Services
              </Button>
              <Button 
                variant="outline" 
                size="sm" 
                onClick={() => handleServiceCategoryClick('refrigerator')}
                className="text-xs"
              >
                Refrigerator
              </Button>
              <Button 
                variant="outline" 
                size="sm" 
                onClick={() => handleServiceCategoryClick('ro')}
                className="text-xs"
              >
                RO Services
              </Button>
              <Button 
                variant="outline" 
                size="sm" 
                onClick={() => handleServiceCategoryClick('geyser')}
                className="text-xs"
              >
                Geyser Services
              </Button>
              <Button 
                variant="outline" 
                size="sm" 
                onClick={() => handleServiceCategoryClick('washing-machine')}
                className="text-xs"
              >
                Washing Machine
              </Button>
              <Button 
                variant="outline" 
                size="sm" 
                onClick={() => handleServiceCategoryClick('microwave')}
                className="text-xs"
              >
                Microwave
              </Button>
            </div>
          </div>
        </div>

        {cartItems.length > 0 && (
          <div className="border-t pt-4">
            <div className="flex justify-between items-center mb-4">
              <span className="font-medium">Total Amount:</span>
              <span className="text-xl font-bold text-primary">₹{getCartTotal()}</span>
            </div>
          </div>
        )}

        <DialogFooter className="flex gap-3">
          <Button variant="outline" onClick={onClose} className="flex-1">
            Cancel
          </Button>
          {cartItems.length > 0 && (
            <>
              <Button onClick={handleContinue} className="flex-1">
                Continue
              </Button>
              <Button onClick={openQuickCheckout} variant="secondary" className="flex-1">
                Quick Checkout
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <ScheduleBookingDialog open={scheduleOpen} onOpenChange={setScheduleOpen} />
    </>
  );
}
