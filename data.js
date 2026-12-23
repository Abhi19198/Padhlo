const skillsData = [
  {
    id: "web-development",
    title: "Web Development",
    icon: "💻",
    themeColor: "#ff073a",
    lastReviewedAt: "2026-12-23", // Links/content reviewed in Sprint 5; re-check before beta launch.
    difficulty: "Beginner Friendly",
    estimatedWeeks: 12, // Guidance estimate at the weekly hours below.
    weeklyHours: 8,
    prerequisites: ["Basic computer use", "No prior coding required"],
    expertTip: "Focus on learning JavaScript deeply before jumping into frameworks like React.",
    shortDesc: "Build websites & web apps using HTML, CSS, JS, and React.",
    fullDesc:
      "Web Development is the art of building websites. It includes Frontend (what users see) and Backend (server logic).",
    careers: ["Frontend Developer", "Backend Developer", "Full Stack Developer", "Web Architect"],
    upcomingJobs: "Frontend, backend, APIs, databases and deployment skills are commonly combined in web roles. Check current job descriptions for the exact tools employers ask for.",
    quizKeywords: ["design", "logic", "web"],
    animation: "spin-slow 20s linear infinite",
    roadmap: [
      {
        topicId: "web-development-basics",
        outcome: "Build a responsive multi-page website with semantic HTML, modern CSS and interactive JavaScript.",
        estimatedMinutes: 1800, // Guidance estimate, not a deadline.
        practiceTask: "Build a personal portfolio with navigation, a project section and one JavaScript interaction such as a filter or form validation.",
        completionCriteria: "The site works on mobile and desktop, uses semantic landmarks, and the JavaScript feature works without console errors.",
        step: "Phase 1: The Basics",
        details:
          "Master HTML5 for structure, CSS3 for styling, and JavaScript (ES6+) for logic. These are the building blocks of the web.",
        resources: ["MDN Web Docs", "FreeCodeCamp"],
      },
      {
        topicId: "web-development-frontend-frameworks",
        outcome: "Build a component-based frontend that manages state, forms and API data.",
        estimatedMinutes: 1800, // Guidance estimate, not a deadline.
        practiceTask: "Build a small React app that fetches public API data, handles loading/error states and filters the results.",
        completionCriteria: "Components are reusable, state updates predictably, and loading, empty and error states are visible.",
        step: "Phase 2: Frontend Frameworks",
        details:
          "Learn React.js (most popular) or Vue/Angular. Understand components, state management, and hooks.",
        resources: ["React Official Docs", "Net Ninja YouTube"],
      },
      {
        topicId: "web-development-backend-database",
        outcome: "Build and document a backend API connected to a database with validation and authentication basics.",
        estimatedMinutes: 2160, // Guidance estimate, not a deadline.
        practiceTask: "Build a Node/Express CRUD API with a database, input validation, hashed passwords and a README with setup steps.",
        completionCriteria: "CRUD endpoints work, invalid input is rejected, secrets stay in environment variables, and setup steps are documented.",
        step: "Phase 3: Backend & Database",
        details:
          "Learn Node.js + Express for server-side logic. Learn MongoDB or SQL (PostgreSQL) for databases.",
        resources: ["Traversy Media", "The Odin Project"],
      },
    ],
    youtube: [
      { resourceId: "web-development-youtube-traversy-media", type: "channel", name: "Traversy Media", link: "https://youtube.com/user/TechGuyWeb/playlists" },
      {
        resourceId: "web-development-youtube-codewithharry-hindi",
        type: "channel",
        language: "hi",
        name: "CodeWithHarry (Hindi)",
        link: "https://youtube.com/c/CodeWithHarry/playlists"
      },
      {
        resourceId: "web-development-youtube-web-dev-simplified",
        type: "channel",
        name: "Web Dev Simplified",
        link: "https://youtube.com/c/WebDevSimplified/playlists"
      },
    ],
    courses: [
      {
        resourceId: "web-development-courses-the-odin-project-free",
        type: "course",
        cost: "free",
        name: "The Odin Project (Free)",
        link: "https://www.theodinproject.com/"
      },
      { resourceId: "web-development-courses-full-stack-open-free", type: "course", cost: "free", name: "Full Stack Open (Free)", link: "https://fullstackopen.com/" },
      { resourceId: "web-development-courses-freecodecamp-responsive-web-design-free", type: "course", language: "en", cost: "free", name: "freeCodeCamp Responsive Web Design (Free)", link: "https://www.freecodecamp.org/learn/2022/responsive-web-design/" },
    ],
    practice: [
      { topic: "Basic DOM Manipulation", difficulty: "Beginner" },
      { topic: "Fetch API Data", difficulty: "Intermediate" },
      { topic: "Build a To-Do App", difficulty: "Intermediate" },
    ],
    projects: ["Personal Portfolio", "Weather App (API)", "E-commerce Store"],
    sampleCode: [
      "const app = new App();",
      "app.render('v1.0.4');",
      "console.log('Online');"
    ]
  },
  {
    id: "app-development",
    title: "App Development",
    icon: "📱",
    themeColor: "#00c2ff",
    lastReviewedAt: "2026-12-23", // Links/content reviewed in Sprint 5; re-check before beta launch.
    difficulty: "Moderate",
    estimatedWeeks: 12, // Guidance estimate at the weekly hours below.
    weeklyHours: 8,
    prerequisites: ["Basic programming concepts help", "A computer that can run an emulator or a physical test phone"],
    expertTip: "Mastering Dart (for Flutter) or JavaScript (for React Native) is the key to smooth app performance.",
    shortDesc:
      "Create mobile apps for Android & iOS using Flutter or React Native.",
    fullDesc:
      "Mobile App Development involves creating software for smartphones. You can choose Native (Kotlin/Swift) or Cross-Platform (Flutter/React Native).",
    careers: ["Android Developer", "iOS Developer", "Cross-Platform App Developer", "Mobile UI Engineer"],
    upcomingJobs: "Mobile roles commonly ask for UI building, state management, API integration, testing and store-release basics. Check current job descriptions before choosing a specialisation.",
    quizKeywords: ["mobile", "logic", "app"],
    animation: "float 6s ease-in-out infinite",
    roadmap: [
      {
        topicId: "app-development-choose-path",
        outcome: "Choose native or cross-platform development and set up the tools to run a first app.",
        estimatedMinutes: 1800, // Guidance estimate, not a deadline.
        practiceTask: "Create a hello-world app in Flutter or React Native and run it on an emulator or physical phone.",
        completionCriteria: "The app launches successfully and you can explain why you chose that path.",
        step: "Phase 1: Choose a Path",
        details:
          "Decide between Native (Android/iOS) or Cross-platform (Flutter/React Native). We recommend Flutter or React Native for beginners.",
        resources: [],
      },
      {
        topicId: "app-development-core-concepts",
        outcome: "Build app screens with navigation, state management and API integration.",
        estimatedMinutes: 1800, // Guidance estimate, not a deadline.
        practiceTask: "Build a notes or expense app with at least three screens, saved state and one API or local-storage flow.",
        completionCriteria: "Navigation works, state survives screen changes, and loading/error states are handled.",
        step: "Phase 2: Core Concepts",
        details:
          "Understand UI Components, State Management, Navigation between screens, and API integration.",
        resources: [],
      },
      {
        topicId: "app-development-deployment",
        outcome: "Prepare a release build and understand store submission requirements without paying for a developer account.",
        estimatedMinutes: 2160, // Guidance estimate, not a deadline.
        practiceTask: "Create a release build locally, write store-listing text and document signing, privacy and testing steps.",
        completionCriteria: "A release build is produced locally and the submission checklist is complete; no paid account is required for this practice.",
        step: "Phase 3: Deployment",
        details:
          "Learn how to build APKs/IPAs and publish to Google Play Store and Apple App Store.",
        resources: [],
      },
    ],
    youtube: [
      {
        resourceId: "app-development-youtube-hitesh-choudhary-hindi",
        type: "channel",
        language: "hi",
        name: "Hitesh Choudhary (Hindi)",
        link: "https://youtube.com/c/HiteshChoudharydotcom/playlists"
      },
      { resourceId: "app-development-youtube-the-net-ninja", type: "channel", name: "The Net Ninja", link: "https://youtube.com/c/TheNetNinja/playlists" },
    ],
    courses: [
      { resourceId: "app-development-courses-flutter-codelab-free", type: "documentation", language: "en", cost: "free", name: "Flutter Codelab (Free)", link: "https://docs.flutter.dev/get-started/codelab" },
      { resourceId: "app-development-courses-react-native-official-docs", type: "documentation", language: "en", cost: "free", name: "React Native - Official Docs", link: "https://reactnative.dev/" },
    ],
    practice: [
      { topic: "Build UI Layouts", difficulty: "Beginner" },
      {
        topic: "State Management (Provider/Redux)",
    difficulty: "Intermediate",
      },
    ],
    projects: ["Note Taking App", "Chat Application", "Expense Tracker"],
    sampleCode: [
      "import 'flutter/material';",
      "void main() => runApp();",
      "const isMobile = true;"
    ]
  },
  {
    id: "data-science",
    title: "Data Science",
    icon: "📊",
    themeColor: "#ffb800",
    lastReviewedAt: "2026-12-23", // Links/content reviewed in Sprint 5; re-check before beta launch.
    difficulty: "Advanced",
    estimatedWeeks: 16, // Guidance estimate at the weekly hours below.
    weeklyHours: 8,
    prerequisites: ["Basic maths", "Basic computer use"],
    expertTip: "Don't just learn library syntax; understand the underlying statistics and math.",
    shortDesc: "Analyze data to find trends & patterns using Python & SQL.",
    fullDesc:
      "Data Science combines math, statistics, and programming to extract meaningful insights from data.",
    careers: ["Data Analyst", "Data Scientist", "Business Intelligence Developer", "Data Engineer"],
    upcomingJobs: "Data roles commonly combine Python, SQL, statistics, visualisation and clear communication of findings. Check current job descriptions for domain and tool expectations.",
    quizKeywords: ["data", "logic", "math"],
    animation: "drift 10s ease-in-out infinite",
    roadmap: [
      {
        topicId: "data-science-python-math",
        outcome: "Use Python for data tasks and explain core statistics and probability ideas.",
        estimatedMinutes: 2400, // Guidance estimate, not a deadline.
        practiceTask: "Write Python notebooks that clean a small CSV and calculate mean, median, spread and simple probabilities.",
        completionCriteria: "Code runs end to end and each result is explained in plain words.",
        step: "Phase 1: Python & Math",
        details:
          "Learn Python basics. Understand Statistics (Mean, Median, Probability) and Linear Algebra.",
        resources: [],
      },
      {
        topicId: "data-science-data-analysis-libraries",
        outcome: "Clean, analyse and visualise a dataset with Pandas, NumPy and charts.",
        estimatedMinutes: 2400, // Guidance estimate, not a deadline.
        practiceTask: "Analyse a public dataset, handle missing values and publish three charts with written insights.",
        completionCriteria: "The notebook is reproducible, charts are labelled, and insights follow from the data.",
        step: "Phase 2: Data Analysis Libraries",
        details:
          "Master Pandas (data manipulation), NumPy (math), and Matplotlib/Seaborn (visualization).",
        resources: [],
      },
      {
        topicId: "data-science-machine-learning-basics",
        outcome: "Train and evaluate simple regression, classification and clustering models.",
        estimatedMinutes: 2880, // Guidance estimate, not a deadline.
        practiceTask: "Build a scikit-learn model with a train/test split, baseline comparison and error analysis.",
        completionCriteria: "Metrics are reported on unseen test data and limitations are documented.",
        step: "Phase 3: Machine Learning Basics",
        details:
          "Learn Scikit-Learn. Understand Linear Regression, Classification, and Clustering algorithms.",
        resources: [],
      },
    ],
    youtube: [
      { resourceId: "data-science-youtube-krish-naik", type: "channel", name: "Krish Naik", link: "https://youtube.com/user/krishnaik06/playlists" },
      { resourceId: "data-science-youtube-statquest", type: "channel", name: "StatQuest", link: "https://youtube.com/c/joshstarmer/playlists" },
    ],
    courses: [
      { resourceId: "data-science-courses-kaggle-courses-free", type: "course", cost: "free", name: "Kaggle Courses (Free)", link: "https://www.kaggle.com/learn" },
      { resourceId: "data-science-courses-coursera-machine-learning-specialization-andrew-ng", type: "course", name: "Coursera - Machine Learning Specialization (Andrew Ng)", link: "https://www.coursera.org/specializations/machine-learning-introduction" },
    ],
    practice: [
      { topic: "Pandas Data Cleaning", difficulty: "Beginner" },
      { topic: "Titanic Survival Prediction", difficulty: "Intermediate" },
    ],
    projects: ["Stock Price Predictor", "Movie Recommendation System"],
    sampleCode: [
      "import pandas as pd",
      "df = pd.read_csv('data')",
      "print(df.describe())"
    ]
  },
  {
    id: "cyber-security",
    title: "Cyber Security",
    icon: "🔒",
    themeColor: "#00e676",
    lastReviewedAt: "2026-12-23", // Links/content reviewed in Sprint 5; re-check before beta launch.
    difficulty: "Very Advanced",
    estimatedWeeks: 20, // Guidance estimate at the weekly hours below.
    weeklyHours: 8,
    prerequisites: ["Basic computer and internet use", "Patience for hands-on labs"],
    expertTip: "Networking is the backbone of security. Learn TCP/IP and OSI model like the back of your hand.",
    shortDesc: "Protect systems & networks from digital attacks.",
    fullDesc:
      "Cyber Security involves protecting computers, servers, mobile devices, electronic systems, networks, and data from malicious attacks.",
    careers: ["Security Analyst", "Ethical Hacker", "Security Architect", "Incident Responder"],
    upcomingJobs: "Security roles commonly build on networking, Linux, risk awareness and documented lab practice. Only test systems you own or have written permission to test.",
    quizKeywords: ["security", "logic", "hacking"],
    animation: "neon-flicker 2s infinite",
    roadmap: [
      {
        topicId: "cyber-security-networking-basics",
        outcome: "Explain how DNS, HTTP, TCP/IP and the OSI model fit together and inspect basic traffic safely.",
        estimatedMinutes: 3000, // Guidance estimate, not a deadline.
        practiceTask: "Diagram a browser request from DNS to HTTP response and capture traffic only on your own lab network.",
        completionCriteria: "You can trace the request step by step and identify where encryption does or does not apply.",
        step: "Phase 1: Networking Basics",
        details:
          "Learn how the internet works. TCP/IP, DNS, HTTP, OSI Model. This is crucial.",
        resources: ["Cisco Networking Academy", "CompTIA Network+ Fundamentals"],
      },
      {
        topicId: "cyber-security-linux-scripting",
        outcome: "Use Linux confidently and automate small security-lab tasks with Bash or Python.",
        estimatedMinutes: 3000, // Guidance estimate, not a deadline.
        practiceTask: "Write a script that checks log files or file permissions on your own machine and reports findings.",
        completionCriteria: "The script runs safely, handles missing files and does not modify system files.",
        step: "Phase 2: Linux & Scripting",
        details:
          "Get comfortable with the Linux command line (Kali Linux). Learn basic Python/Bash scripting.",
        resources: ["The Linux Command Line (Book)", "OverTheWire (Wargames)"],
      },
      {
        topicId: "cyber-security-ethical-hacking",
        outcome: "Assess vulnerabilities in authorised labs and write a clear remediation report.",
        estimatedMinutes: 3600, // Guidance estimate, not a deadline.
        practiceTask: "Complete a beginner lab on TryHackMe/Hack The Box or a local vulnerable VM and document findings.",
        completionCriteria: "Only authorised targets were used, evidence is recorded and each finding has a fix.",
        step: "Phase 3: Ethical Hacking",
        details:
          "Learn about Vulnerability Assessment, Penetration Testing (Web/Network), and tools like Metasploit, Burp Suite.",
        resources: ["eJPT Certification", "TCM Security (Practical Ethical Hacking)"],
      },
    ],
    youtube: [
      { resourceId: "cyber-security-youtube-networkchuck", type: "channel", name: "NetworkChuck", link: "https://youtube.com/c/NetworkChuck/playlists" },
      { resourceId: "cyber-security-youtube-david-bombal", type: "channel", name: "David Bombal", link: "https://youtube.com/c/DavidBombal/playlists" },
    ],
    courses: [
      { resourceId: "cyber-security-courses-tryhackme-interactive", type: "course", name: "TryHackMe (Interactive)", link: "https://tryhackme.com/" },
      { resourceId: "cyber-security-courses-hack-the-box", type: "course", name: "Hack The Box", link: "https://www.hackthebox.com/" },
    ],
    practice: [
      { topic: "Capture The Flag (CTF)", difficulty: "Intermediate" },
      { topic: "OWASP Top 10", difficulty: "Advanced" },
    ],
    projects: [
      "Password Strength Checker (Educational)",
      "Network Scanner",
      "Vulnerability Scanner",
    ],
    sampleCode: [
      "nmap -sV target.ip",
      "chmod +x exploit.py",
      "nmap -sV 127.0.0.1"
    ]
  },
  {
    id: "ai-ml",
    title: "AI & Machine Learning",
    icon: "🧠",
    themeColor: "#a855f7",
    lastReviewedAt: "2026-12-23", // Links/content reviewed in Sprint 5; re-check before beta launch.
    difficulty: "Advanced",
    estimatedWeeks: 20, // Guidance estimate at the weekly hours below.
    weeklyHours: 10,
    prerequisites: ["Python basics", "School-level maths; deeper maths is covered in phase 1"],
    expertTip: "Start with Scikit-learn to understand patterns before moving to heavy Deep Learning models.",
    shortDesc: "Teach computers to learn and make decisions.",
    fullDesc:
      "Artificial Intelligence and Machine Learning enable computers to learn from data. This includes Deep Learning, NLP, and Computer Vision.",
    careers: ["ML Engineer", "AI Researcher", "NLP Scientist", "Computer Vision Engineer"],
    upcomingJobs: "AI/ML roles commonly combine Python, data handling, model evaluation, APIs and monitoring. Check current job descriptions for research versus engineering expectations.",
    quizKeywords: ["ai", "logic", "math", "smart"],
    animation: "pulse-brain 4s ease-in-out infinite",
    roadmap: [
      {
        topicId: "ai-ml-python-math-core",
        outcome: "Use Python and core linear algebra, calculus and probability ideas behind ML models.",
        estimatedMinutes: 3600, // Guidance estimate, not a deadline.
        practiceTask: "Implement vectors, matrices and gradient descent from scratch in NumPy and plot the loss curve.",
        completionCriteria: "The implementation matches library results closely and you can explain each maths step.",
        step: "Phase 1: Python & Math Core",
        details:
          "Solidify Python skills. Master Linear Algebra, Calculus, and Probability. These are the engines of AI.",
        resources: ["3Blue1Brown (Math)", "Sentdex (Python)"],
      },
      {
        topicId: "ai-ml-deep-learning",
        outcome: "Train and evaluate a neural network with PyTorch or TensorFlow.",
        estimatedMinutes: 4800, // Guidance estimate, not a deadline.
        practiceTask: "Train an image or text classifier, track validation metrics and inspect wrong predictions.",
        completionCriteria: "The model beats a simple baseline or the gap is explained, and evaluation uses unseen data.",
        step: "Phase 2: Deep Learning",
        details:
          "Dive into Neural Networks. Learn TensorFlow or PyTorch. Understand CNNs (Images) and RNNs/Transformers (Text).",
        resources: ["Fast.ai", "DeepLearning.AI"],
      },
      {
        topicId: "ai-ml-deployment-mlops",
        outcome: "Serve a model through an API and monitor inputs, outputs and failures.",
        estimatedMinutes: 3600, // Guidance estimate, not a deadline.
        practiceTask: "Wrap a trained model in FastAPI/Flask with validation, health checks, logging and a README.",
        completionCriteria: "The API returns predictions, rejects bad input and documents model limits.",
        step: "Phase 3: Deployment & MLOps",
        details:
          "Learn how to deploy models via APIs (Flask/FastAPI) and monitor them in production.",
        resources: ["MLOps.community", "Made With ML"],
      },
    ],
    youtube: [
      { resourceId: "ai-ml-youtube-sentdex", type: "channel", name: "Sentdex", link: "https://youtube.com/user/sentdex/playlists" },
      { resourceId: "ai-ml-youtube-two-minute-papers", type: "channel", name: "Two Minute Papers", link: "https://youtube.com/user/keeroyz/playlists" },
    ],
    courses: [
      { resourceId: "ai-ml-courses-fast-ai-free", type: "course", cost: "free", name: "Fast.ai (Free)", link: "https://www.fast.ai/" },
      { resourceId: "ai-ml-courses-andrew-ng-s-deep-learning", type: "course", name: "Andrew Ng's Deep Learning", link: "https://www.coursera.org/" },
    ],
    practice: [
      { topic: "Digit Recognition (MNIST)", difficulty: "Beginner" },
      { topic: "Build a Chatbot", difficulty: "Intermediate" },
    ],
    projects: ["Face Recognition System", "AI Text Summarizer", "Autonomous Car Sim"],
    sampleCode: [
      "model = Sequential()",
      "model.train(epochs=100)",
      "print('Brain Ready')"
    ]
  },
  {
    id: "cloud-computing",
    title: "Cloud Computing",
    icon: "☁️",
    themeColor: "#4f8cff",
    lastReviewedAt: "2026-12-23", // Links/content reviewed in Sprint 5; re-check before beta launch.
    difficulty: "Moderate",
    estimatedWeeks: 12, // Guidance estimate at the weekly hours below.
    weeklyHours: 6,
    prerequisites: ["Basic networking concepts help", "No paid cloud account is required to learn the concepts"],
    expertTip: "Infrastructure as Code (Terraform) is as important as the Cloud provider itself.",
    shortDesc: "Manage servers & services on AWS, Azure, or Google Cloud.",
    fullDesc:
      "Cloud Computing is key for modern apps. Stop managing physical servers and let AWS/Azure/GCP handle infrastructure.",
    careers: ["Cloud Architect", "Cloud Engineer", "Solutions Architect", "Cloud Consultant"],
    upcomingJobs: "Cloud roles commonly combine one provider, networking, identity, automation, containers and cost awareness. Verify free-tier limits before creating any cloud account.",
    quizKeywords: ["cloud", "logic", "server"],
    animation: "float-alt 8s ease-in-out infinite",
    roadmap: [
      {
        topicId: "cloud-computing-cloud-basics",
        outcome: "Explain IaaS, PaaS, SaaS, virtual machines, storage and identity basics.",
        estimatedMinutes: 1200, // Guidance estimate, not a deadline.
        practiceTask: "Draw an architecture for a small web app and label compute, storage, database, identity and networking.",
        completionCriteria: "Each service choice has a reason and a cost/free-tier caution.",
        step: "Phase 1: Cloud Basics",
        details:
          "Understand IaaS, PaaS, SaaS. Learn basic services like EC2 (Virtual Machines) and S3 (Storage).",
        resources: ["AWS Fundamentals"],
      },
      {
        topicId: "cloud-computing-certification-hands-on",
        outcome: "Use core cloud services hands-on while staying inside verified free limits.",
        estimatedMinutes: 1680, // Guidance estimate, not a deadline.
        practiceTask: "Follow a free lab or local simulation to host a static site or serverless function; do not enter card details.",
        completionCriteria: "The project works or is simulated locally, and free-tier limits and cleanup steps are documented.",
        step: "Phase 2: Certification & Hands-on",
        details:
          "Prepare for AWS Cloud Practitioner or Azure Fundamentals. Build real projects using cloud services.",
        resources: ["Cloud Academy", "ExamPro"],
      },
      {
        topicId: "cloud-computing-serverless-containers",
        outcome: "Package an app with Docker and explain serverless and Kubernetes trade-offs.",
        estimatedMinutes: 1440, // Guidance estimate, not a deadline.
        practiceTask: "Dockerise a small API, run it locally and write when serverless or Kubernetes would be overkill.",
        completionCriteria: "The container builds and runs from documented commands, with no secrets in the image.",
        step: "Phase 3: Serverless & Containers",
        details:
          "Master Lambda (Serverless functions), Docker, and Kubernetes for scalable apps.",
        resources: ["Docker Docs", "Kubernetes.io"],
      },
    ],
    youtube: [
      { resourceId: "cloud-computing-youtube-tech-world-with-nana", type: "channel", name: "Tech World with Nana", link: "https://youtube.com/c/TechWorldwithNana/playlists" },
      { resourceId: "cloud-computing-youtube-stephane-maarek", type: "channel", name: "Stephane Maarek", link: "https://www.youtube.com/@stephanemaarek/playlists" },
    ],
    courses: [
      { resourceId: "cloud-computing-courses-aws-free-tier", type: "platform", name: "AWS Free Tier", link: "https://aws.amazon.com/free/" },
      { resourceId: "cloud-computing-courses-a-cloud-guru", type: "course", cost: "paid", name: "A Cloud Guru", link: "https://acloudguru.com/" },
    ],
    practice: [
      { topic: "Host a Static Website on S3", difficulty: "Beginner" },
      { topic: "Deploy App with Docker", difficulty: "Intermediate" },
    ],
    projects: ["Serverless API", "Auto-scaling Web App", "Cloud File Storage"],
    sampleCode: [
      "aws s3 sync ./dist s3://",
      "kubectl apply -f pod.yml",
      "docker build -t app ."
    ]
  },
  {
    id: "devops",
    title: "DevOps",
    icon: "♾️",
    themeColor: "#ff8e3c",
    lastReviewedAt: "2026-12-23", // Links/content reviewed in Sprint 5; re-check before beta launch.
    difficulty: "Advanced",
    estimatedWeeks: 16, // Guidance estimate at the weekly hours below.
    weeklyHours: 8,
    prerequisites: ["Basic programming or scripting", "Basic Git and command-line use help"],
    expertTip: "Automate everything. If you have to do it twice, it should be a script.",
    shortDesc: "Bridge the gap between Development and Operations.",
    fullDesc:
      "DevOps focuses on automating the software delivery process. It's about culture, automation, and platform engineering.",
    careers: ["DevOps Engineer", "Site Reliability Engineer (SRE)", "Platform Engineer", "Release Manager"],
    upcomingJobs: "DevOps roles commonly combine Linux, CI/CD, infrastructure as code, observability and incident response. Check current job descriptions for provider-specific tools.",
    quizKeywords: ["devops", "logic", "automation"],
    animation: "spin-slow 15s linear infinite",
    roadmap: [
      {
        topicId: "devops-linux-scripting",
        outcome: "Administer Linux basics and automate repetitive tasks with Bash.",
        estimatedMinutes: 2400, // Guidance estimate, not a deadline.
        practiceTask: "Write a backup/cleanup script with dry-run mode, logging and safe error handling.",
        completionCriteria: "The script is idempotent where practical and never deletes files without an explicit safe path.",
        step: "Phase 1: Linux & Scripting",
        details:
          "You must love the terminal. Master Bash scripting and Linux system administration.",
        resources: ["SadServers", "Linux Journey"],
      },
      {
        topicId: "devops-cicd-pipelines",
        outcome: "Build a CI/CD pipeline that tests and packages an app automatically.",
        estimatedMinutes: 2400, // Guidance estimate, not a deadline.
        practiceTask: "Add GitHub Actions to a small project to run tests on every push and pull request.",
        completionCriteria: "A failing test fails the pipeline and a passing run produces a clear status.",
        step: "Phase 2: CI/CD Pipelines",
        details:
          "Learn Jenkins, GitHub Actions, or GitLab CI. Automate testing and deployment.",
        resources: ["GitHub Actions Docs", "Jenkins.io"],
      },
      {
        topicId: "devops-infrastructure-as-code",
        outcome: "Define infrastructure declaratively and review changes before applying them.",
        estimatedMinutes: 2880, // Guidance estimate, not a deadline.
        practiceTask: "Write Terraform or Ansible for a local/small example and document plan, apply and destroy steps.",
        completionCriteria: "Configuration is version-controlled, variables/secrets are separated and teardown is documented.",
        step: "Phase 3: Infrastructure as Code",
        details:
          "Learn Terraform or Ansible. Define your infrastructure in code files, not manual clicks.",
        resources: ["HashiCorp Learn", "Ansible Academy"],
      },
    ],
    youtube: [
      { resourceId: "devops-youtube-jeff-geerling", type: "channel", name: "Jeff Geerling", link: "https://youtube.com/user/geerlingguy/playlists" },
      { resourceId: "devops-youtube-devops-toolkit", type: "channel", name: "DevOps Toolkit", link: "https://youtube.com/c/DevOpsToolkit/playlists" },
    ],
    courses: [
      { resourceId: "devops-courses-kodekloud", type: "course", cost: "paid", name: "KodeKloud", link: "https://kodekloud.com/" },
    ],
    practice: [
      { topic: "Write a cleanup bash script", difficulty: "Beginner" },
      { topic: "Set up a Jenkins Pipeline", difficulty: "Intermediate" },
    ],
    projects: ["CI/CD for a Node App", "Terraform AWS Infra", "Monitoring Dashboard"],
    sampleCode: [
      "git push origin main",
      "status: deploying...",
      "pipeline: success ✅"
    ]
  },
  {
    id: "game-development",
    title: "Game Development",
    icon: "🎮",
    themeColor: "#ff4fd8",
    lastReviewedAt: "2026-12-23", // Links/content reviewed in Sprint 5; re-check before beta launch.
    difficulty: "Advanced",
    estimatedWeeks: 16, // Guidance estimate at the weekly hours below.
    weeklyHours: 8,
    prerequisites: ["Basic programming concepts help", "A computer that can run Unity or Unreal for later phases"],
    expertTip: "Finish small games first. Scope creep is the biggest enemy of game devs.",
    shortDesc: "Create 2D/3D games using Unity (C#) or Unreal (C++).",
    fullDesc:
      "Game Development is where creativity meets logic. Build immersive worlds and interactive experiences.",
    careers: ["Game Programmer", "Game Designer", "Level Designer", "Technical Artist"],
    upcomingJobs: "Game roles commonly combine programming, maths, design iteration and finished playable projects. A small completed game is stronger evidence than an unfinished large idea.",
    quizKeywords: ["game", "logic", "creative"],
    animation: "float 5s ease-in-out infinite",
    roadmap: [
      {
        topicId: "game-development-choose-engine-language",
        outcome: "Set up Unity/C# or Unreal/C++ and build a first playable scene.",
        estimatedMinutes: 2400, // Guidance estimate, not a deadline.
        practiceTask: "Create a tiny game with movement, collision and a win/lose condition.",
        completionCriteria: "The game runs, can be restarted and has a clear objective.",
        step: "Phase 1: Choose Engine & Language",
        details:
          "Unity (C#) is great for beginners/indie. Unreal (C++) is for AAA graphics. Pick one.",
        resources: ["Unity Learn", "Unreal Online Learning"],
      },
      {
        topicId: "game-development-game-math-physics",
        outcome: "Use vectors, collisions and rigidbodies to control game movement.",
        estimatedMinutes: 2400, // Guidance estimate, not a deadline.
        practiceTask: "Build a Pong or platformer prototype with tuned movement and collision responses.",
        completionCriteria: "Movement feels predictable and edge cases such as tunneling or sticking are handled.",
        step: "Phase 2: Game Mathematics & Physics",
        details:
          "Understand Vectors, Collisions, and Rigidbodies. Learn how objects interact in a virtual space.",
        resources: ["Freya Holmér (YouTube)", "Game Math Book"],
      },
      {
        topicId: "game-development-game-design-patterns",
        outcome: "Organise game code with state machines, pooling and reusable components.",
        estimatedMinutes: 2880, // Guidance estimate, not a deadline.
        practiceTask: "Refactor a small game to use a state machine and object pooling for repeated objects.",
        completionCriteria: "Code is easier to change and performance-sensitive spawning avoids repeated allocation.",
        step: "Phase 3: Game Design Patterns",
        details:
          "Learn Object Pooling, Singletons, and State Machines to organize complex game code.",
        resources: ["Game Programming Patterns (Nystrom)", "Unity Patterns Docs"],
      },
    ],
    youtube: [
      { resourceId: "game-development-youtube-brackeys-unity", type: "channel", name: "Brackeys (Unity)", link: "https://youtube.com/user/Brackeys/playlists" },
      { resourceId: "game-development-youtube-gmtk-game-design", type: "channel", name: "GMTK (Game Design)", link: "https://youtube.com/user/McBacon1337/playlists" },
    ],
    courses: [
      { resourceId: "game-development-courses-unity-learn-free", type: "course", cost: "free", name: "Unity Learn (Free)", link: "https://learn.unity.com/" },
      { resourceId: "game-development-courses-gamedev-tv", type: "course", cost: "paid", name: "Gamedev.tv", link: "https://www.gamedev.tv/" },
    ],
    practice: [
      { topic: "Pong Clone", difficulty: "Beginner" },
      { topic: "Platformer Physics", difficulty: "Intermediate" },
    ],
    projects: ["Endless Runner", "Top-down Shooter", "3D Exploration Game"],
    sampleCode: [
      "void Update() {",
      "  transform.Translate();",
      "  if (collision) die();",
      "}"
    ]
  },
  {
    id: "blockchain",
    title: "Blockchain & Web3",
    icon: "🔗",
    themeColor: "#facc15",
    lastReviewedAt: "2026-12-23", // Links/content reviewed in Sprint 5; re-check before beta launch.
    difficulty: "Very Advanced",
    estimatedWeeks: 16, // Guidance estimate at the weekly hours below.
    weeklyHours: 8,
    prerequisites: ["JavaScript basics help", "Basic web development concepts help"],
    expertTip: "Security is everything in Web3. One bug in a contract can lose millions. Audit your code.",
    shortDesc: "Build decentralized apps (dApps) using Solidity.",
    fullDesc:
      "Blockchain is the future of trustless transaction. Build Smart Contracts and decentralized applications on Ethereum/Solana.",
    careers: ["Blockchain Developer", "Smart Contract Auditor", "dApp Developer", "Web3 Architect"],
    upcomingJobs: "Blockchain roles commonly combine smart-contract security, testing, wallet integration and clear risk communication. Never practise with real funds or private keys.",
    quizKeywords: ["blockchain", "logic", "crypto"],
    animation: "drift 12s ease-in-out infinite",
    roadmap: [
      {
        topicId: "blockchain-fundamentals",
        outcome: "Explain hashing, blocks, consensus, wallets and transaction signing.",
        estimatedMinutes: 2400, // Guidance estimate, not a deadline.
        practiceTask: "Use a blockchain demo/testnet to create a wallet and send a test transaction; never use real funds.",
        completionCriteria: "You can explain what a private key controls and why it must never be shared.",
        step: "Phase 1: Blockchain Fundamentals",
        details:
          "Understand how Blockchain works. Hashing, Mining, Consensus, and Wallets (Metamask).",
        resources: ["Blockchain Demo (Anders)", "Web3.py Docs"],
      },
      {
        topicId: "blockchain-smart-contracts",
        outcome: "Write, test and deploy a simple Solidity contract to a testnet or local chain.",
        estimatedMinutes: 2400, // Guidance estimate, not a deadline.
        practiceTask: "Build a voting or token contract with unit tests for access control and failure cases.",
        completionCriteria: "Tests pass, only authorised actions succeed and deployment steps are documented.",
        step: "Phase 2: Smart Contracts",
        details:
          "Learn Solidity (for Ethereum). Write code that lives on the blockchain forever.",
        resources: ["Solidity by Example", "LearnX in Y minutes"],
      },
      {
        topicId: "blockchain-frontend-integration",
        outcome: "Connect a web frontend to a smart contract with wallet and network checks.",
        estimatedMinutes: 2880, // Guidance estimate, not a deadline.
        practiceTask: "Build a dApp page that reads contract state and handles wrong-network and rejected-transaction states.",
        completionCriteria: "The UI never asks for a private key and errors are shown clearly.",
        step: "Phase 3: Frontend Integration",
        details:
          "Use Ethers.js or Web3.js to connect your React frontend to your Smart Contracts.",
        resources: ["Nader Dabit (Web3)", "Alchemy University"],
      },
    ],
    youtube: [
      { resourceId: "blockchain-youtube-dapp-university", type: "channel", name: "Dapp University", link: "https://youtube.com/c/DappUniversity/playlists" },
      { resourceId: "blockchain-youtube-whiteboard-crypto", type: "channel", name: "Whiteboard Crypto", link: "https://youtube.com/c/WhiteboardCrypto/playlists" },
    ],
    courses: [
      { resourceId: "blockchain-courses-cryptozombies-free", type: "course", cost: "free", name: "CryptoZombies (Free)", link: "https://cryptozombies.io/" },
      { resourceId: "blockchain-courses-buildspace", type: "course", name: "Buildspace", link: "https://buildspace.so/" },
    ],
    practice: [
      { topic: "Create a Hello World Contract", difficulty: "Beginner" },
      { topic: "Mint an NFT", difficulty: "Intermediate" },
    ],
    projects: ["Decentralized Voting App", "NFT Marketplace", "Defi Staking App"],
    sampleCode: [
      "contract MyDApp {",
      "  mapping(id => user);",
      "  function mintNFT();",
      "}"
    ]
  },
  {
    id: "ui-ux",
    title: "UI/UX Design",
    icon: "🎨",
    themeColor: "#ff6b81",
    lastReviewedAt: "2026-12-23", // Links/content reviewed in Sprint 5; re-check before beta launch.
    difficulty: "Beginner Friendly",
    estimatedWeeks: 10, // Guidance estimate at the weekly hours below.
    weeklyHours: 6,
    prerequisites: ["No coding required", "Interest in how people use products"],
    expertTip: "Good design is invisible. Focus on the user's journey, not just pretty colors.",
    shortDesc: "Design beautiful and usable interfaces using Figma.",
    fullDesc:
      "UI (User Interface) is how it looks. UX (User Experience) is how it works. Master both to build products people love.",
    careers: ["UI Designer", "UX Designer", "Product Designer", "User Researcher"],
    upcomingJobs: "UI/UX roles commonly combine visual design, user research, prototyping, accessibility and portfolio case studies. Check current job descriptions for research versus visual-design emphasis.",
    quizKeywords: ["design", "creative", "ui"],
    animation: "float-alt 10s ease-in-out infinite",
    roadmap: [
      {
        topicId: "ui-ux-design-principles",
        outcome: "Apply hierarchy, spacing, typography, colour and contrast principles.",
        estimatedMinutes: 1080, // Guidance estimate, not a deadline.
        practiceTask: "Redesign one app screen and annotate the hierarchy, spacing and contrast decisions.",
        completionCriteria: "The redesign is readable, accessible and each major change has a reason.",
        step: "Phase 1: Design Principles",
        details:
          "Learn Color Theory, Typography, Spacing, and Contrast. Understand Visual Hierarchy.",
        resources: ["Canva Design School", "Laws of UX"],
      },
      {
        topicId: "ui-ux-figma-tools",
        outcome: "Build reusable Figma components with auto-layout and a clickable prototype.",
        estimatedMinutes: 1320, // Guidance estimate, not a deadline.
        practiceTask: "Create a small UI kit and prototype a three-screen flow.",
        completionCriteria: "Components are reusable, spacing is consistent and the prototype flow works.",
        step: "Phase 2: Tools (Figma)",
        details:
          "Master Figma. Learn Frames, Auto-Layout, Components, and Prototyping.",
        resources: ["Figma Bootcamp", "Config by Figma"],
      },
      {
        topicId: "ui-ux-ux-research",
        outcome: "Plan simple user research and turn findings into design changes.",
        estimatedMinutes: 1200, // Guidance estimate, not a deadline.
        practiceTask: "Interview or test with a few users, record pain points and revise one flow.",
        completionCriteria: "Findings are separated from opinions and at least one change is traced to evidence.",
        step: "Phase 3: UX Research",
        details:
          "Learn User Personas, Wireframing, User Flows, and Usability Testing.",
        resources: ["Nielsen Norman Group", "UX Collective"],
      },
    ],
    youtube: [
      { resourceId: "ui-ux-youtube-designcourse", type: "channel", name: "DesignCourse", link: "https://youtube.com/user/DesignCourse/playlists" },
      { resourceId: "ui-ux-youtube-flux-academy", type: "channel", name: "Flux Academy", link: "https://youtube.com/c/FluxWithRanSegall/playlists" },
    ],
    courses: [
      { resourceId: "ui-ux-courses-google-ux-design-cert", type: "course", cost: "paid", name: "Google UX Design Cert", link: "https://grow.google/certificates/ux-design/" },
      { resourceId: "ui-ux-courses-refactoring-ui-book", type: "book", cost: "paid", name: "Refactoring UI (Book)", link: "https://www.refactoringui.com/" },
    ],
    practice: [
      { topic: "Redesign a Popular App", difficulty: "Intermediate" },
      { topic: "Create a UI Kit", difficulty: "Advanced" },
    ],
    projects: ["E-commerce App Redesign", "Food Delivery App UI", "Personal Portfolio Design"],
    sampleCode: [
      "/* UI/UX Principles */",
      "const design = {",
      "  spacing: '8px',",
      "  primary: '#FF003C',",
      "  isUserHappy: true",
      "};",
      "design.animate();"
    ]
  },
];
