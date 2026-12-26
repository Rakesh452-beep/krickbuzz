// Tata IPL T20 franchises and Indian player pool used across the live demo.
export type IplTeam = {
  code: string;
  name: string;
  shortName: string;
  homeVenue: string;
  indianPlayers: string[];
};

export const IPL_TEAMS: IplTeam[] = [
  {
    code: "MI",
    name: "Mumbai Indians",
    shortName: "Mumbai",
    homeVenue: "Wankhede Stadium, Mumbai",
    indianPlayers: ["Rohit Sharma", "Suryakumar Yadav", "Hardik Pandya", "Tilak Varma", "Ishan Kishan", "Krunal Pandya", "Nehal Wadhera", "Jasprit Bumrah", "Akash Madhwal", "Piyush Chawla"],
  },
  {
    code: "RCB",
    name: "Royal Challengers Bengaluru",
    shortName: "Bengaluru",
    homeVenue: "M. Chinnaswamy Stadium, Bengaluru",
    indianPlayers: ["Virat Kohli", "Rajat Patidar", "Mohammed Siraj", "Yash Dayal", "Mahipal Lomror", "Karn Sharma", "Vijaykumar Vyshak"],
  },
  {
    code: "CSK",
    name: "Chennai Super Kings",
    shortName: "Chennai",
    homeVenue: "M. A. Chidambaram Stadium, Chennai",
    indianPlayers: ["MS Dhoni", "Ruturaj Gaikwad", "Ravindra Jadeja", "Shivam Dube", "Tushar Deshpande", "Rajeshwaran K.", "Mukesh Choudhary", "Prashant Solanki"],
  },
  {
    code: "SRH",
    name: "Sunrisers Hyderabad",
    shortName: "Hyderabad",
    homeVenue: "Rajiv Gandhi Stadium, Hyderabad",
    indianPlayers: ["Abhishek Sharma", "Ishan Kishan", "Nitish Kumar Reddy", "Bhuvneshwar Kumar", "Umran Malik", "Mayank Agarwal", "Rahul Tripathi"],
  },
  {
    code: "KKR",
    name: "Kolkata Knight Riders",
    shortName: "Kolkata",
    homeVenue: "Eden Gardens, Kolkata",
    indianPlayers: ["Ajinkya Rahane", "Rinku Singh", "Varun Chakaravarthy", "Harshit Rana", "Vaibhav Arora", "Angkrish Raghuvanshi", "Ramandeep Singh"],
  },
  {
    code: "DC",
    name: "Delhi Capitals",
    shortName: "Delhi",
    homeVenue: "Arun Jaitley Stadium, Delhi",
    indianPlayers: ["KL Rahul", "Axar Patel", "Kuldeep Yadav", "Abishek Porel", "Prithvi Shaw", "Mukesh Kumar", "Khaleel Ahmed"],
  },
  {
    code: "PBKS",
    name: "Punjab Kings",
    shortName: "Punjab",
    homeVenue: "PCA Stadium, Mohali",
    indianPlayers: ["Shreyas Iyer", "Arshdeep Singh", "Prabhsimran Singh", "Shashank Singh", "Harpreet Brar", "Rahul Chahar", "Anmolpreet Singh"],
  },
  {
    code: "RR",
    name: "Rajasthan Royals",
    shortName: "Jaipur",
    homeVenue: "Sawai Mansingh Stadium, Jaipur",
    indianPlayers: ["Sanju Samson", "Yashasvi Jaiswal", "Riyan Parag", "Dhruv Jurel", "Sandeep Sharma", "Avesh Khan", "Kunal Singh Rathore"],
  },
  {
    code: "GT",
    name: "Gujarat Titans",
    shortName: "Ahmedabad",
    homeVenue: "Narendra Modi Stadium, Ahmedabad",
    indianPlayers: ["Shubman Gill", "Sai Sudharsan", "Mohammed Shami", "Rahul Tewatia", "Vijay Shankar", "Abhinav Manohar", "Ravisrinivasan Sai Kishore"],
  },
  {
    code: "LSG",
    name: "Lucknow Super Giants",
    shortName: "Lucknow",
    homeVenue: "Ekana Cricket Stadium, Lucknow",
    indianPlayers: ["Rishabh Pant", "Ayush Badoni", "Avesh Khan", "Mohsin Khan", "Devdutt Padikkal", "Ravi Bishnoi", "Krunal Pandya"],
  },
];

export const DEMO_TEAM_A = IPL_TEAMS[0]; // Mumbai Indians
export const DEMO_TEAM_B = IPL_TEAMS[1]; // Royal Challengers Bengaluru
export const DEMO_TARGET = 189; // RCB 188/5 in 20 overs

// Exact embedded images from the Stitch Intro design, stored locally so they
// do not depend on private Stitch `aida` asset URLs (which require sign-in).
export const IMAGES = {
  heroMatch: "/images/hero_cricket_stadium.jpg",
  cricketBall: "/images/cricket_ball_leather.jpg",
};

// Realistic IPL player names used by the local 3s ball simulator and Ask the Match answers.
export const BATSMEN = [
  "Suryakumar Yadav",
  "Rohit Sharma",
  "Tilak Varma",
  "Hardik Pandya",
  "Ishan Kishan",
  "Nehal Wadhera",
  "Krunal Pandya",
];
export const BOWLERS = [
  "Mohammed Siraj",
  "Jasprit Bumrah",
  "Yash Dayal",
  "Kuldeep Yadav",
  "Ravindra Jadeja",
  "Axar Patel",
  "Arshdeep Singh",
  "Varun Chakaravarthy",
];
