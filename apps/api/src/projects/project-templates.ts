/** Ready-made projects. day = days after the project starts. */
export interface TemplateTask {
  title: string;
  notes?: string | null;
  day?: number | null;
}
export interface TemplatePart {
  skuId: string;
  groupName: string;
  quantity: number;
}
interface ReadyTemplate {
  id: string;
  name: string;
  type: 'products' | 'it' | 'marketing';
  tasks: TemplateTask[];
}

const tasks = (...rows: [number, string][]): TemplateTask[] => rows.map(([day, title]) => ({ title, day }));

export const READY_TEMPLATES: ReadyTemplate[] = [
  {
    id: 'ready-cctv', name: 'CCTV installation', type: 'products',
    tasks: tasks(
      [1, 'Visit the site and mark camera points'], [2, 'Agree the drawing with the customer'], [4, 'Check components and buy what is missing'], [6, 'Lay the cables'],
      [8, 'Fix cameras, recorder and power'], [9, 'Set up recording and mobile view'], [10, 'Test every camera, day and night'], [11, 'Train the customer and get the handover signed'],
    ),
  },
  {
    id: 'ready-panel', name: 'Panel assembly', type: 'products',
    tasks: tasks(
      [1, 'Agree the drawing and parts list'], [3, 'Check components and buy what is missing'], [5, 'Prepare the enclosure and fix the rails'], [7, 'Mount the components'],
      [9, 'Do the wiring and labels'], [10, 'Test the panel and write the report'], [11, 'Customer inspection'], [12, 'Pack and send'],
    ),
  },
  {
    id: 'ready-website', name: 'Website', type: 'it',
    tasks: tasks(
      [2, 'Agree the pages and content list'], [4, 'Collect logo, text and photos'], [8, 'Design the home page'], [10, 'Customer approves the design'], [18, 'Build all pages'],
      [21, 'Test on phone and computer'], [23, 'Make the changes the customer asked for'], [25, 'Go live with domain and SSL'], [26, 'Train the customer'],
    ),
  },
  {
    id: 'ready-app', name: 'App or software', type: 'it',
    tasks: tasks(
      [5, 'Write down what the app must do'], [10, 'Design the screens'], [12, 'Customer approves the screens'], [30, 'Build the first version'],
      [35, 'Test and fix'], [40, 'Customer tests it'], [45, 'Go live'], [50, 'Train the users'],
    ),
  },
  {
    id: 'ready-network', name: 'Network setup', type: 'it',
    tasks: tasks(
      [1, 'Visit the site and count the points'], [2, 'Draw the network plan'], [4, 'Check components and buy what is missing'], [6, 'Lay the cables and fix the rack'],
      [8, 'Set up router, switches and Wi-Fi'], [9, 'Test speed at every point'], [10, 'Give the customer the network drawing'],
    ),
  },
  {
    id: 'ready-support', name: 'Yearly support', type: 'it',
    tasks: tasks(
      [1, 'List everything that is covered'], [3, 'Agree the contact person and reply time'], [90, 'First quarter check'], [180, 'Second quarter check'],
      [270, 'Third quarter check'], [330, 'Send the renewal quotation'], [360, 'Last check and renewal'],
    ),
  },
  {
    id: 'ready-seo', name: 'SEO', type: 'marketing',
    tasks: tasks(
      [2, 'Get website and Search Console access'], [5, 'Check the website and list problems'], [8, 'Choose the search words'], [14, 'Fix titles, speed and broken links'],
      [20, 'Write the first pages'], [25, 'Set up the Google Business Profile'], [30, 'Send the first monthly report'],
    ),
  },
  {
    id: 'ready-social', name: 'Social media', type: 'marketing',
    tasks: tasks(
      [2, 'Get access to the pages'], [4, 'Agree the style and topics'], [6, 'Make the post calendar for the month'], [10, 'Design the posts'],
      [12, 'Customer approves the posts'], [13, 'Schedule the posts'], [30, 'Send the monthly report'],
    ),
  },
  {
    id: 'ready-ads', name: 'Google and Meta ads', type: 'marketing',
    tasks: tasks(
      [2, 'Get access to the ad accounts'], [3, 'Agree the goal, area and budget'], [5, 'Set up lead and sale tracking'], [7, 'Write the ads and make the pictures'],
      [8, 'Customer approves the ads'], [9, 'Start the ads'], [16, 'Check the results and improve'], [30, 'Send the monthly report'],
    ),
  },
  {
    id: 'ready-landing', name: 'Campaign website', type: 'marketing',
    tasks: tasks(
      [2, 'Agree the offer and the form'], [5, 'Write and design the page'], [7, 'Customer approves the page'], [9, 'Build the page and test the form'],
      [10, 'Connect leads to the CRM'], [11, 'Go live'],
    ),
  },
];
