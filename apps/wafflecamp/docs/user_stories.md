Waffles & House Camp Portal: User Stories & Feature Specifications

1.0 Introduction: Defining the Need for a Centralized System

This document translates the complex operational needs of the Waffles & House camp into a clear blueprint for a custom-built membership portal. Currently managed across disparate spreadsheets and manual processes, camp operations are prone to error and consume significant volunteer effort. The user stories and specifications outlined below are designed to create a single source of truth, automate critical administrative tasks, and eliminate data entry errors. The primary goal is to reclaim over 100 volunteer hours annually, allowing camp leadership to focus on creating memorable experiences rather than managing data. This directly mitigates the risk of volunteer burnout and ensures institutional knowledge is captured in a system, not in disparate spreadsheets that are difficult to hand off to new leadership. This document will serve as the foundational guide for the portal's development, ensuring the final product directly addresses the core challenges of running a large-scale, community-driven organization.

2.0 Core User Personas

To understand the system's requirements, we must first define the key users within the camp ecosystem. Each persona has distinct needs and will interact with the portal in a unique way.

* Applicant: A prospective camp member applying to join Waffles & House for the first time. Their journey is defined by the application, interview, and payment process.
* Member: A fully paid and approved camp member with access to a personal dashboard to manage their logistical information, view schedules, and sign up for shifts.
* Camp Admin: A core organizer responsible for the end-to-end membership pipeline. Their responsibilities include reviewing applications, conducting interviews, managing member data, and handling camp logistics like signing up for the food permit with Central Nevada HD and coordinating vendor deadlines.
* Camp Lead: A senior organizer responsible for finances, such as finalizing the budget and making payments to vendors like 'Assisted Erection' for the main tent, and overall camp strategy. They require high-level dashboards and financial reporting.
* Team Lead: A designated lead for a specific operational area, such as Infrastructure, who manages the inventory of 50 Amp cables, plans the power grid distribution, and coordinates with 'Sunbelt Rental' for heavy equipment; Meals, who finalizes the meal plan, places orders with 'Bonanza Foods' based on daily headcounts, and manages the 'Chilly' refrigerated container inventory; or Build/Strike. They need specialized tools to manage team rosters, schedules, and resources.

The following sections detail the specific functional requirements necessary to serve these users and streamline camp operations.

3.0 Epic: Applicant Onboarding & Interview Workflow

Automating the applicant journey is the most critical first step in reducing administrative overhead. The current system relies on disconnected Squarespace forms, manual spreadsheet tracking for interviews, and individual email follow-ups. This epic aims to replace that fragmented process with a professional, transparent, and seamless experience. The goal is to create a unified workflow that efficiently guides an applicant from initial interest to fully-fledged camp member with minimal manual intervention from Camp Admins.

3.1 User Stories

* As an Applicant, I want to fill out a single online application form, so that all my information is captured in one place.
* As an Applicant, I want to receive an automated welcome email upon submission, so that I have confirmation my application was received.
* As an Applicant, I want to track the status of my application online, so that I don't have to email admins for updates.
* As a Camp Admin, I want to view all new applications in a single, filterable queue, so that I can efficiently manage the review process.
* As a Camp Admin, I want to assign an application to a specific interviewer, so that the interview workflow is clear.
* As a Camp Admin, I want to see a unified view of interview notes from all interviewers for a single applicant, so that we can make a collaborative decision.
* As an Applicant, I want to schedule my interview via an integrated scheduling tool (e.g., Cal.com), so that I can easily find a time that works for both me and the interviewer.
* As a Camp Admin, I want to approve or reject an application with a single click, so that the system can trigger the appropriate automated email notification.
* As an Approved Applicant, I want to receive an email with a unique, secure link to a payment page, so that I can pay my camp dues.
* As a Camp Admin, I want payment confirmation from our payment processor (e.g., Givebutter) to be received via webhook, so that the applicant's status is automatically updated to "Member" without manual data entry from a CSV file.

A successful onboarding workflow is the foundation of the member lifecycle, ensuring that from day one, members are empowered to manage their own experience through the self-service dashboard.

4.0 Epic: Member Self-Service & Profile Management

The objective of this epic is to empower members to manage their own logistical information, which reduces the communication burden on admins and improves data accuracy. This directly solves the current pain point where members must contact admins via email or WhatsApp to update their details, which then requires manual changes in a master spreadsheet. A self-service portal provides members with autonomy and ensures that camp leadership always has access to the most current data.

4.1 User Stories

* As a Member, I want to log in to a personal dashboard, so that I can access all my camp-related information.
* As a Member, I want to view and update my personal details, such as my emergency contact information, T-shirt size, and dietary restrictions (e.g., 'Vegetarian', 'Nut Allergy'), so that the camp has the most current information.
* As a Member, I want to set and modify my on-playa arrival and departure dates, so that Team Leads have accurate information for scheduling.
* As a Member, I want to indicate if I am bringing a bicycle, so that Build Leads can plan for adequate bike rack space.
* As a Member, I want to view my assigned shelter (e.g., 'RV #3', 'Shiftpod 14'), so that I know my placement within the camp.
* As a Member, I want to view a shift calendar and sign up for available shifts (e.g., 'Waffles shift', 'Cooking shift', 'Cleaning Crew'), so that I can fulfill my camp responsibilities.
* As a Member, I want the system to only show me shifts for which I am eligible based on my arrival and departure dates, so that I cannot sign up for a Monday shift if I arrive on Tuesday.
* As a Member, I want to declare items I'm bringing for camp storage (e.g., Shiftpods, AC units, bikes) so that leads can plan for the off-season storage container capacity.

By empowering members with these self-service tools, we not only improve data integrity but also create the granular, real-time dataset required for the advanced administrative and operational views that follow.

5.0 Epic: Camp Administration & Operations Management

This epic focuses on providing Camp Admins and Team Leads with the real-time, queryable data needed to manage logistics, scheduling, and resource planning. It replaces the current error-prone process of manually counting cells to determine meal headcounts, cross-referencing multiple tabs to assign build/strike tasks, and parsing text blobs to identify who is staying in which RV. These administrative tools are the core of the portal's value, transforming static data into an interactive and intelligent command center for running the camp.

5.1 User Stories

* As a Camp Admin, I want a global member search and filtering tool, so that I can quickly find members based on criteria like payment status, shelter type, or arrival date.
* As a Camp Admin, I want a drag-and-drop interface to assign members to shelters (RVs, Shiftpods, Tents), so that I can easily manage camp layout and capacity.
* As a Camp Admin, I want to query shelter assignments, so that I can instantly answer questions like "Who is in RV #3?".
* As a Team Lead, I want to view a master shift calendar with coverage visibility, so that I can see which shifts are understaffed.
* As a Meals Lead, I want to get an instant headcount for any given day, filterable by dietary restrictions, so that I can accurately answer "How many vegans on Wednesday?" for food ordering.
* As an Infrastructure Lead, I want to see a list of all RVs with their power requirements (30 AMP vs. 50 AMP), so that I can plan the power grid distribution.
* As a Camp Lead, I want a vendor management dashboard to track payment status for key vendors like "United Site Services," "Sunbelt Rental," and "Peik Construction," so that I can manage the camp's $90,000+ budget and avoid payment-on-playa issues.
* As a Build Lead, I want a digital, mobile-friendly view of the build week task list (e.g., "Layout grid for shipping containers," "Call CES for generator delivery," "Install AC units in Chilly"), so I can coordinate the complex setup sequence without relying on a printed PDF.
* As a Strike Lead, I want a queryable view of strike tasks broken down by day ("Saturday Strike" vs. "Sunday Strike"), so I can manage the teardown and ensure tasks like "Put rented waffle irons in boxes" are completed on the correct day.
* As an Inventory Manager, I want a simple inventory tracking module for critical supplies (e.g., "2" Wood Screws," "Sanitization test strips," "AAA batteries"), so I can see current stock levels and manage the shopping list proactively.
* As a Camp Admin, I want to generate a one-click Google Sheets export of the live roster, so that we have a familiar, offline-capable backup for on-playa operations.

Defining these core operational capabilities in user stories ensures the next step—translating them into testable Gherkin specifications—is grounded in clear, stakeholder-validated requirements.

6.0 Gherkin Feature Specifications

To ensure the implemented logic precisely meets the camp's requirements, key user stories are translated into the Gherkin syntax (Given/When/Then). This format provides concrete, testable acceptance criteria that serve as a clear and unambiguous contract between the camp's needs and the developer's work.

6.1 Feature: Application Approval and Payment

Feature: Application Approval and Payment Status Automation

  Scenario: An admin approves an applicant who then successfully pays
    Given I am a Camp Admin logged into the portal
    And an applicant "John Doe" exists with a status of "Interview Notes Submitted"
    When I approve the application for "John Doe"
    Then the system should send a payment link email to "John Doe"
    And the application status for "John Doe" should be updated to "Approved - Awaiting Payment"
    When the system receives a successful payment webhook from Givebutter for "John Doe"
    Then the status for "John Doe" should be updated to "Member - Paid"
    And "John Doe" should receive a payment confirmation and welcome email
    And "John Doe" should now have access to the member dashboard


6.2 Feature: Shift Eligibility

Feature: Shift Eligibility Based on Arrival and Departure Dates

  Scenario: A member can only see and sign up for shifts while they are on-playa
    Given I am a Member logged into the portal
    And my arrival date is set to "Wednesday, August 27th"
    And my departure date is set to "Sunday, August 31st"
    When I navigate to the shift signup calendar
    Then I should not see any shifts scheduled for "Tuesday, August 26th"
    And I should see available shifts for "Thursday, August 28th"
    And the system should allow me to sign up for a shift on "Thursday, August 28th"


6.3 Feature: Daily Dietary Headcount

Feature: Automated Daily Headcount for Meal Planning

  Scenario: A Meals Lead needs an accurate dietary count for a specific day
    Given I am a Meals Lead logged into the portal
    And Member A is a "Vegetarian" arriving Tuesday and departing Saturday
    And Member B has a "Nut Allergy" arriving Wednesday and departing Monday
    And Member C is a "Vegetarian" arriving Monday and departing Wednesday (departs at noon)
    When I view the headcount report for "Wednesday"
    Then the system should display a total of "2" members on-playa for dinner
    And the system should display a "Vegetarian" count of "1"
    And the system should display a "Nut Allergy" count of "1"
