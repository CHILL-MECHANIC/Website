import { useState } from "react";
import { Link } from "react-router-dom";
import { Menu, X, ShoppingCart, User, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/contexts/AuthContext";
import { useAdmin } from "@/hooks/useAdmin";
import logo from "@/assets/Logo.webp";
import ServiceSearch from "@/components/ServiceSearch";
import LocationPicker from "@/components/LocationPicker";
interface HeaderProps {
  cartItemsCount?: number;
}
export default function Header({
  cartItemsCount = 0
}: HeaderProps) {
  const appStoreUrl = "https://play.google.com/store/apps/details?id=com.connoissuerbeta.ChillMechanic";
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const {
    profile,
    signOut
  } = useAuth();
  const {
    isAdmin
  } = useAdmin();
  const services = [{
    name: "AC Service",
    path: "/services/ac/gurgaon"
  }, {
    name: "Refrigerator Service",
    path: "/services/refrigerator/gurgaon"
  }, {
    name: "RO Service",
    path: "/services/ro/gurgaon"
  }, {
    name: "Geyser Service",
    path: "/services/geyser/gurgaon"
  }, {
    name: "Washing Machine Service",
    path: "/services/washing-machine/gurgaon"
  }, {
    name: "Microwave Service",
    path: "/services/microwave/gurgaon"
  }, {
    name: "Water Dispenser Service",
    path: "/services/water-dispenser/gurgaon"
  }, {
    name: "Deep Freezer Service",
    path: "/services/deep-freezer/gurgaon"
  }];
  return <header className="site-header bg-background border-b sticky top-0 z-50">
      <div className="container mx-auto px-3 rounded-lg">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 lg:flex-nowrap">
          {/* Logo and location */}
          <div className="contents lg:flex lg:min-w-0 lg:flex-1 lg:items-center lg:gap-3">
            <Link to="/" className="order-1 flex shrink-0 items-center gap-2 lg:order-none">
              <img src={logo} alt="The Chill Mechanic" className="h-10 w-10" />
              <span className="flex flex-col leading-none">
                <span className="text-sm font-bold tracking-wide text-[#1277BD] sm:text-base">CHILL</span>
                <span className="text-sm font-bold tracking-wide text-[#FBB044] sm:text-base">MECHANIC</span>
              </span>
            </Link>
            <div className="order-3 w-full min-w-0 lg:order-none lg:w-auto lg:min-w-0 lg:max-w-[16rem] lg:flex-1">
              <LocationPicker />
            </div>
          </div>

          {/* Desktop Navigation */}
          <nav className="hidden lg:flex shrink-0 items-center space-x-6">
            <Link to="/" className="hover:text-primary transition-colors">HOME</Link>
            
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="hover:text-primary font-semibold text-base">SERVICES</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                {services.map(service => <DropdownMenuItem key={service.path} asChild>
                    <Link to={service.path}>{service.name}</Link>
                  </DropdownMenuItem>)}
              </DropdownMenuContent>
            </DropdownMenu>

            <Link to="/about" className="hover:text-primary transition-colors">ABOUT US</Link>
          </nav>

          {/* Cart, Profile and CTA */}
          <div className="order-2 ml-auto flex shrink-0 items-center justify-end space-x-4 lg:order-none lg:ml-0 lg:flex-1">
            <Link to="/cart" className="relative">
              <ShoppingCart className="h-6 w-6 hover:text-primary transition-colors" />
              {cartItemsCount > 0 && <Badge variant="secondary" className="absolute -top-2 -right-2 h-5 w-5 rounded-full p-0 flex items-center justify-center text-xs">
                  {cartItemsCount}
                </Badge>}
            </Link>
            
            <ServiceSearch />

            {/* Profile Dropdown */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="hidden lg:inline-flex">
                  <User className="h-5 w-5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {profile ? <>
                    <DropdownMenuItem asChild>
                      <Link to="/profile">View Profile</Link>
                    </DropdownMenuItem>
                    {isAdmin && <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem asChild>
                        <Link to="/admin" className="text-primary font-medium">Admin Dashboard</Link>
                      </DropdownMenuItem>
                    </>}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => signOut()}>
                      Sign Out
                    </DropdownMenuItem>
                  </> : <>
                    <DropdownMenuItem asChild>
                      <Link to="/auth">Sign In</Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <Link to="/auth">Sign Up</Link>
                    </DropdownMenuItem>
                  </>}
              </DropdownMenuContent>
            </DropdownMenu>
            
            <Button variant="default" className="hidden lg:inline-flex" asChild>
              <a href={appStoreUrl} target="_blank" rel="noopener noreferrer nofollow">Get The App</a>
            </Button>

            <a
              href={appStoreUrl}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="lg:hidden"
              aria-label="Download the app"
              title="Download the app"
            >
              <Download className="h-6 w-6 hover:text-primary transition-colors" />
            </a>

            {/* Mobile menu button */}
            <Button variant="ghost" size="sm" className="lg:hidden" onClick={() => setIsMenuOpen(!isMenuOpen)}>
              {isMenuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
            </Button>
          </div>
        </div>

        {/* Mobile Navigation */}
        {isMenuOpen && <nav className="mt-4 pb-4 lg:hidden border-t pt-4">
            <div className="flex flex-col space-y-3">
              <Link to="/" className="hover:text-primary transition-colors" onClick={() => setIsMenuOpen(false)}>
                Home
              </Link>
              
              <div className="space-y-2">
                <div className="font-medium text-primary">Services</div>
                {services.map(service => <Link key={service.path} to={service.path} className="block ml-4 hover:text-primary transition-colors" onClick={() => setIsMenuOpen(false)}>
                    {service.name}
                  </Link>)}
              </div>
              
              <Link to="/about" className="hover:text-primary transition-colors" onClick={() => setIsMenuOpen(false)}>
                About Us
              </Link>

              {/* Mobile Profile Section */}
              {profile ? <>
                  <Link to="/profile" className="hover:text-primary transition-colors" onClick={() => setIsMenuOpen(false)}>
                    View Profile
                  </Link>
                  {isAdmin && <Link to="/admin" className="text-primary font-medium hover:text-primary/80 transition-colors" onClick={() => setIsMenuOpen(false)}>
                      Admin Dashboard
                    </Link>}
                  <Button variant="ghost" className="justify-start p-0 h-auto hover:text-primary" onClick={() => signOut()}>
                    Sign Out
                  </Button>
                </> : <Link to="/auth" className="hover:text-primary transition-colors" onClick={() => setIsMenuOpen(false)}>
                  Sign In / Sign Up
                </Link>}
              
              <Button variant="default" className="w-full mt-4" asChild>
                <a href={appStoreUrl} target="_blank" rel="noopener noreferrer nofollow" onClick={() => setIsMenuOpen(false)}>
                  Get The App
                </a>
              </Button>
            </div>
          </nav>}
      </div>
    </header>;
}
