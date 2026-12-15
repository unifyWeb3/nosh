/**
 * Public demo accounts. These are seeded in test mode only and are already
 * documented in the README. Keep this list as the single source for the demo
 * UI so a kitchen's number cannot drift between pages.
 */
export const DEMO_PIN = "123456";

export interface DemoVendorLogin {
  slug: string;
  name: string;
  staffName: string;
  phone: string;
  note?: string;
}

export const DEMO_VENDOR_LOGINS: DemoVendorLogin[] = [
  {
    slug: "mama-put",
    name: "Mama Put Kitchen",
    staffName: "Mama Put Owner",
    phone: "08000000001",
  },
  {
    slug: "suya-spot",
    name: "Suya Spot",
    staffName: "Suya Spot Owner",
    phone: "08000000002",
  },
  {
    slug: "green-bowl",
    name: "Green Bowl",
    staffName: "Green Bowl Owner",
    phone: "08000000003",
  },
  {
    slug: "oau-shuttle",
    name: "OAU Campus Shuttle",
    staffName: "Shuttle Desk",
    phone: "08000000004",
    note: "Tickets need FEATURE_TICKETS=true",
  },
];

export const DEMO_MULTI_KITCHEN_LOGIN = {
  name: "Nosh Demo Owner",
  phone: "08000000009",
  note: "Mama Put, Suya Spot and Green Bowl",
};

export const DEMO_STUDENT_LOGIN = {
  name: "Ada Obi",
  phone: "08000000010",
};

export const DEMO_RIDER_LOGIN = {
  name: "Nosh Demo Rider",
  phone: "08000000011",
};
