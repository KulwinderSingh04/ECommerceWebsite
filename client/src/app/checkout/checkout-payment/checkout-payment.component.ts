import {
  AfterViewChecked,
  Component,
  ElementRef,
  Input,
  OnDestroy,
  ViewChild
} from '@angular/core';
import { FormGroup } from '@angular/forms';
import { ToastrService } from 'ngx-toastr';
import { BasketService } from 'src/app/basket/basket.service';
import { Basket } from 'src/app/shared/models/basket';
import { Address } from 'src/app/shared/models/user';
import { CheckoutService } from '../checkout.service';
import { NavigationExtras, Router } from '@angular/router';
import {
  Stripe,
  StripeCardCvcElement,
  StripeCardExpiryElement,
  StripeCardNumberElement,
  loadStripe
} from '@stripe/stripe-js';
import { firstValueFrom } from 'rxjs';
import { OrderToCreate } from 'src/app/shared/models/order';

@Component({
  selector: 'app-checkout-payment',
  templateUrl: './checkout-payment.component.html',
  styleUrls: ['./checkout-payment.component.scss']
})
export class CheckoutPaymentComponent implements AfterViewChecked, OnDestroy {
  @Input() checkoutForm?: FormGroup;

  @ViewChild('cardNumber') cardNumberElement?: ElementRef;
  @ViewChild('cardExpiry') cardExpiryElement?: ElementRef;
  @ViewChild('cardCvc') cardCvcElement?: ElementRef;

  stripe: Stripe | null = null;
  cardNumber?: StripeCardNumberElement;
  cardExpiry?: StripeCardExpiryElement;
  cardCvc?: StripeCardCvcElement;

  cardNumberComplete = false;
  cardExpiryComplete = false;
  cardCvcComplete = false;
  cardErrors: any;
  loading = false;

  private stripeMounted = false;
  private stripeLoading = false;

  constructor(
    private basketService: BasketService,
    private checkoutService: CheckoutService,
    private toastr: ToastrService,
    private router: Router
  ) {}

  ngAfterViewChecked(): void {
    this.tryInitializeStripe();
  }

  private async tryInitializeStripe() {
    if (this.stripeMounted || this.stripeLoading) return;
    if (!this.cardNumberElement || !this.cardExpiryElement || !this.cardCvcElement) return;

    this.stripeLoading = true;

    try {
      const stripe = await loadStripe(
        'pk_test_51TJrmm1wMAAIDuzVy6ea3AMQxpsSf2MMQg0E9V707ols1kC65ZPKVwXclxyWPLbDcqmOEatjlaRzyMDFsRTuioGa00OJmSjoLq'
      );

      if (!stripe) {
        this.toastr.error('Stripe failed to initialize');
        this.stripeLoading = false;
        return;
      }

      this.stripe = stripe;
      const elements = stripe.elements();

      if (!elements) {
        this.toastr.error('Stripe elements could not be created');
        this.stripeLoading = false;
        return;
      }

      this.cardNumber = elements.create('cardNumber');
      this.cardNumber.mount(this.cardNumberElement.nativeElement);
      this.cardNumber.on('change', event => {
        this.cardNumberComplete = event.complete;
        this.cardErrors = event.error ? event.error.message : null;
      });

      this.cardExpiry = elements.create('cardExpiry');
      this.cardExpiry.mount(this.cardExpiryElement.nativeElement);
      this.cardExpiry.on('change', event => {
        this.cardExpiryComplete = event.complete;
        this.cardErrors = event.error ? event.error.message : null;
      });

      this.cardCvc = elements.create('cardCvc');
      this.cardCvc.mount(this.cardCvcElement.nativeElement);
      this.cardCvc.on('change', event => {
        this.cardCvcComplete = event.complete;
        this.cardErrors = event.error ? event.error.message : null;
      });

      this.stripeMounted = true;
    } catch (error) {
      console.error(error);
      this.toastr.error('Error loading Stripe');
    } finally {
      this.stripeLoading = false;
    }
  }

  get paymentFormComplete() {
    return !!(
      this.checkoutForm?.get('paymentForm')?.valid &&
      this.cardNumberComplete &&
      this.cardExpiryComplete &&
      this.cardCvcComplete
    );
  }

  async submitOrder() {
    this.loading = true;
    const basket = this.basketService.getCurrentBasketValue();

    if (!basket) {
      this.loading = false;
      throw new Error('cannot get basket');
    }

    try {
      const createdOrder = await this.createOrder(basket);
      const paymentResult = await this.confirmPaymentWithStripe(basket);

      if (paymentResult.paymentIntent) {
        this.basketService.deleteBasket(basket);
        const navigationExtras: NavigationExtras = { state: createdOrder };
        this.router.navigate(['checkout/success'], navigationExtras);
      } else if (paymentResult.error) {
        this.toastr.error(paymentResult.error.message);
      }
    } catch (error: any) {
      console.log(error);
      this.toastr.error(error.message || 'Payment failed');
    } finally {
      this.loading = false;
    }
  }

  private async confirmPaymentWithStripe(basket: Basket | null) {
    if (!basket) throw new Error('Basket is null');
    if (!this.stripe) throw new Error('Stripe has not been initialized');
    if (!this.cardNumber) throw new Error('Card number element is not ready');

    return await this.stripe.confirmCardPayment(basket.clientSecret!, {
      payment_method: {
        card: this.cardNumber,
        billing_details: {
          name: this.checkoutForm?.get('paymentForm')?.get('nameOnCard')?.value
        }
      }
    });
  }

  private async createOrder(basket: Basket | null) {
    if (!basket) throw new Error('Basket is null');
    const orderToCreate = this.getOrderToCreate(basket);
    return await firstValueFrom(this.checkoutService.createOrder(orderToCreate));
  }

  private getOrderToCreate(basket: Basket): OrderToCreate {
    const deliveryMethodId = this.checkoutForm?.get('deliveryForm')?.get('deliveryMethod')?.value;
    const shipToAddress = this.checkoutForm?.get('addressForm')?.value as Address;

    if (!deliveryMethodId || !shipToAddress) {
      throw new Error('Problem with basket');
    }

    return {
      basketId: basket.id,
      deliveryMethodId: deliveryMethodId,
      shipToAddress: shipToAddress
    };
  }

  ngOnDestroy(): void {
    this.cardNumber?.destroy();
    this.cardExpiry?.destroy();
    this.cardCvc?.destroy();
  }
}