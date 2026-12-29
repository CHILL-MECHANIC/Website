import { useState } from "react";
import FrequentBundles from "@/components/FrequentBundles";
import CouponBox from "@/components/CouponBox";
import { useNavigate } from "react-router-dom";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Trash2, Minus, Plus, ShoppingBag, CalendarIcon } from "lucide-react";
import ScheduleBookingDialog from "@/components/ScheduleBookingDialog";
import { useCart } from "@/contexts/CartContext";

export default function Cart() {
  const navigate = useNavigate();
  const { 
    cartItems, 
    removeFromCart, 
    updateQuantity, 
    clearCart, 
    getCartTotal, 
    getCartSubtotal,
    getBundleSavings,
    getCouponDiscount,
    couponCode,
    getCartItemsCount
  } = useCart();

  const [showSchedulingModal, setShowSchedulingModal] = useState(false);
  const [showClearCartConfirm, setShowClearCartConfirm] = useState(false);

  if (cartItems.length === 0) {
    return (
      <div className="min-h-screen bg-background">
        <Header cartItemsCount={getCartItemsCount()} />
        
        <div className="container mx-auto px-4 py-16">
          <div className="text-center max-w-md mx-auto">
            <ShoppingBag className="h-24 w-24 mx-auto text-muted-foreground mb-6" />
            <h1 className="text-3xl font-bold mb-4">Your cart is empty</h1>
            <p className="text-muted-foreground mb-8">
              Add some services to get started with your booking.
            </p>
            <Button onClick={() => navigate("/")} size="lg">
              Browse Services
            </Button>
          </div>
        </div>
      </div>
    );
  }


  return (
    <div className="min-h-screen bg-background">
      <Header cartItemsCount={getCartItemsCount()} />
      
      <div className="container mx-auto px-4 py-8">
        <div className="max-w-4xl mx-auto">
          <div className="flex items-center justify-between mb-8">
            <h1 className="text-3xl font-bold">Your Cart</h1>
            <Button 
              variant="outline" 
              onClick={() => setShowClearCartConfirm(true)}
              className="text-destructive hover:text-destructive"
            >
              Clear Cart
            </Button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            {/* Cart Items */}
            <div className="lg:col-span-2 space-y-4">
              {cartItems.map((item) => (
                <Card key={item.id}>
                  <CardContent className="p-4 sm:p-6">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex-1">
                        <h3 className="text-lg font-semibold mb-2">{item.name}</h3>
                        <div className="text-sm text-muted-foreground space-y-1">
                          {item.description.map((desc, index) => (
                            <div key={index}>{desc}</div>
                          ))}
                        </div>
                        <div className="text-lg font-bold text-primary mt-2">
                          ₹{item.price}
                        </div>
                      </div>
                      
                      <div className="flex items-center space-x-3">
                        {/* Quantity Controls */}
                        <div className="flex items-center space-x-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => updateQuantity(item.id, item.quantity - 1)}
                            disabled={item.quantity <= 1}
                          >
                            <Minus className="h-4 w-4" />
                          </Button>
                          <span className="w-8 text-center font-medium">{item.quantity}</span>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => updateQuantity(item.id, item.quantity + 1)}
                          >
                            <Plus className="h-4 w-4" />
                          </Button>
                        </div>
                        
                        {/* Remove Button */}
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => removeFromCart(item.id)}
                          className="text-destructive hover:text-destructive"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                    
                    {/* Item Total */}
                    <div className="mt-4 pt-4 border-t flex justify-between items-center">
                      <span className="font-medium">Subtotal:</span>
                      <span className="font-bold text-primary">₹{item.price * item.quantity}</span>
                    </div>
                  </CardContent>
                </Card>
              ))}

              <FrequentBundles />
            </div>

            {/* Cart Summary */}
            <div className="lg:col-span-1">
              <Card className="lg:sticky lg:top-8">
                <CardHeader>
                  <CardTitle>Order Summary</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  {/* Order Summary */}
                  <CouponBox />

                  {(getBundleSavings().length > 0 || getCouponDiscount() > 0) && (
                    <div className="space-y-1 text-sm">
                      <div className="flex justify-between">
                        <span>Subtotal</span>
                        <span>₹{getCartSubtotal()}</span>
                      </div>
                      {getCouponDiscount() > 0 && (
                        <div className="flex justify-between text-green-700">
                          <span>Coupon {couponCode}</span>
                          <span>-₹{getCouponDiscount()}</span>
                        </div>
                      )}
                      {getBundleSavings().map(b => (
                        <div key={b.bundleId} className="flex justify-between text-green-700">
                          <span>Bundle saving <span className="text-xs text-muted-foreground">({b.title})</span></span>
                          <span>-₹{b.amount}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex justify-between text-lg font-bold">
                    <span>Total ({getCartItemsCount()} items)</span>
                    <span className="text-primary">
                      ₹{getCartTotal()}
                    </span>
                  </div>
                  
                  <Button 
                    className="w-full" 
                    size="lg"
                    onClick={() => setShowSchedulingModal(true)}
                  >
                    <CalendarIcon className="mr-2 h-4 w-4" />
                    Schedule Booking
                  </Button>
                  
                  <Button 
                    variant="outline" 
                    className="w-full"
                    onClick={() => navigate("/")}
                  >
                    Continue Shopping
                  </Button>
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      </div>
      
      <ScheduleBookingDialog open={showSchedulingModal} onOpenChange={setShowSchedulingModal} />

      <Dialog open={showClearCartConfirm} onOpenChange={setShowClearCartConfirm}>
        <DialogContent className="max-w-sm rounded-2xl border-border/70 p-6 shadow-xl sm:rounded-2xl">
          <div className="flex flex-col items-center text-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-destructive/10">
              <Trash2 className="h-6 w-6 text-destructive" />
            </div>
            <DialogHeader className="space-y-2 text-center sm:text-center">
              <DialogTitle className="text-xl">Clear your cart?</DialogTitle>
              <DialogDescription className="text-sm leading-6 text-muted-foreground">
                This will remove {getCartItemsCount() === 1 ? 'the service' : `all ${getCartItemsCount()} services`} from your cart{couponCode ? ' and the applied coupon' : ''}. You will need to add {getCartItemsCount() === 1 ? 'it' : 'them'} again before you can book.
              </DialogDescription>
            </DialogHeader>
            <div className="mt-6 grid w-full grid-cols-2 gap-3">
              <Button type="button" variant="outline" className="h-11" onClick={() => setShowClearCartConfirm(false)}>
                Keep cart
              </Button>
              <Button
                type="button"
                variant="destructive"
                className="h-11"
                onClick={() => {
                  clearCart();
                  setShowClearCartConfirm(false);
                }}
              >
                Clear cart
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      
      <Footer />
    </div>
  );
}