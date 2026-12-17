# EmCab – Problem Statement

## Context
In an emergency, the time between "someone needs medical help" and "a trained responder arrives" decides outcomes. Today a citizen in most Indian cities must:

- find and dial a phone number, then describe their location verbally (often inaccurately),
- accept whatever vehicle is available, with no idea of its size, equipment or price,
- wait without knowing who is coming, where they are, or when they will arrive,
- negotiate or be surprised by the bill afterwards, with no written record of the care given.

Ambulance operators have the opposite problem: no structured way to receive requests, find the nearest free vehicle, or keep a record of trips and treatment.

## Problem
There is no simple, ride-hailing-style way for a citizen to **request the right level of emergency transport, see it coming in real time, and receive a transparent bill and treatment summary afterwards**.

## Proposed solution – EmCab (Em-Ambulance Service)
A web application, inspired by Uber/Rapido, with three roles:

| Role | What they do |
|---|---|
| **Citizen** | Registers/logs in, shares location (automatic GPS or a manual pin on the map), chooses a service tier, sees a fare estimate, books, tracks the assigned driver live, can change service (+₹1,000) or cancel, and receives an invoice + treatment description after the trip. |
| **Driver** | Registers only with a **company-issued token** (so only verified crews can drive), goes online, streams real GPS position, accepts or rejects offered bookings, moves the trip through arrived → patient on board → completed, and files a post-treatment report. A person can hold both a citizen and a driver identity and switch between them. |
| **Admin** | Issues/revokes driver tokens, manages service pricing, and monitors users, drivers and bookings from a dashboard. |

### Service tiers (from the design whiteboard)
| Service | Price band |
|---|---|
| First-Aid Bike (first aid on the spot, no transport) | ₹350 (flat) |
| Mini Van to hospital after first aid | + ₹2,000 (flat) |
| Mini Van Ambulance | ₹1,500 – ₹2,500 |
| Mid-Size Ambulance | ₹3,000 – ₹5,000 |
| Full-Scale Ambulance | ₹5,000 – ₹15,000 |

Price within a band is determined by **distance, time and location**.

## Success criteria
- A citizen can go from login to a confirmed booking in under 30 seconds.
- The nearest available driver of the requested tier is offered the job automatically.
- The citizen always sees the driver's name, phone, live location and ETA once assigned.
- Every completed trip produces a persisted invoice and treatment report.
- Only token-verified drivers can receive bookings.
