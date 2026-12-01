/**
 * Home kitchen (cottage food) label statements by US state, for the
 * suggestion under "Home kitchen statement" on /food-labels/.
 *
 * Compiled 2026-12-01 from secondary guides (cottagefoodlawlibrary.org,
 * findhomegrown.com, info.mycustombakes.com, permitdeck.com) and, for
 * Oregon, ORS 616.723(6)(a). These are suggestions only: the page always
 * tells the customer to check their state's current rules, and prints
 * exactly what they type.
 *
 * text: suggested statement, or '' when the state has no set sentence.
 * note: short extra guidance shown under the suggestion.
 */
window.yeffoprintFoodLabelStates = {
	AL: { name: 'Alabama', text: 'This food is not inspected by the Alabama Department of Public Health or a local health department. This product may contain allergens.', note: 'At least 10-point type.' },
	AK: { name: 'Alaska', text: 'This food was made in a home kitchen, is not regulated or inspected, and may contain allergens.', note: '' },
	AZ: { name: 'Arizona', text: 'This product was produced in a home kitchen that may come in contact with common food allergens and pet allergens and is not subject to public health inspection.', note: 'Arizona labels also carry your ADHS registration number.' },
	AR: { name: 'Arkansas', text: 'This product was produced in a private residence that is exempt from state licensing and inspection. This product may contain allergens.', note: 'Arkansas labels also show the date made.' },
	CA: { name: 'California', text: 'Made in a Home Kitchen', note: 'California asks for this in 12-point type on the front, with your registration or permit number and county.' },
	CO: { name: 'Colorado', text: 'This product was produced in a home kitchen that is not subject to state licensure or inspection and that may also process common food allergens such as tree nuts, peanuts, eggs, soy, wheat, milk, fish, and crustacean shellfish. This product is not intended for resale.', note: 'Colorado labels also show the date made. Some guides add sesame to the allergen list, and the rules change on January 1, 2027.' },
	CT: { name: 'Connecticut', text: 'Made in a Cottage Food Operation that is not Subject to Routine Government Food Safety Inspection.', note: 'At least 10-point type.' },
	DE: { name: 'Delaware', text: 'This food is made in a Cottage Food Establishment and is NOT subject to routine Government Food Safety Inspections.', note: 'At least 10-point type. Delaware labels also show a production date or lot number.' },
	DC: { name: 'District of Columbia', text: 'Made by a cottage food business that is not subject to the District of Columbia’s food safety regulations.', note: 'At least 10-point type.' },
	FL: { name: 'Florida', text: 'Made in a cottage food operation that is not subject to Florida’s food safety regulations.', note: 'At least 10-point type.' },
	GA: { name: 'Georgia', text: 'This product was produced at a residential property that is exempt from state inspection. This product may contain allergens.', note: 'This is the wording from Georgia’s 2025 law. Older state guidance uses different wording, so it’s worth confirming with the Georgia Department of Agriculture.' },
	HI: { name: 'Hawaii', text: 'Made in a home kitchen not routinely inspected by the Department of Health.', note: '' },
	ID: { name: 'Idaho', text: 'This product is not subject to government food safety inspection or licensing requirements. It may contain allergens.', note: '' },
	IL: { name: 'Illinois', text: 'This product was produced in a home kitchen not inspected by a health department that may also process common food allergens. If you have safety concerns, contact your local health department.', note: '' },
	IN: { name: 'Indiana', text: 'This product is home produced and processed and the production area has not been inspected by the Indiana Department of Health. NOT FOR RESALE.', note: 'At least 10-point type. Homestead vendors use different wording.' },
	IA: { name: 'Iowa', text: 'This product was produced at a residential property that is exempt from state licensing and inspection.', note: 'Licensed home food processing establishments use different wording.' },
	KS: { name: 'Kansas', text: '', note: '' },
	KY: { name: 'Kentucky', text: 'This product is home-produced and processed.', note: 'At least 10-point type. Kentucky labels also show the date processed.' },
	LA: { name: 'Louisiana', text: 'This product was not produced in a licensed or regulated facility.', note: 'Louisiana doesn’t set exact words, but the label has to say this in some form.' },
	ME: { name: 'Maine', text: '', note: '' },
	MD: { name: 'Maryland', text: 'Made by a cottage food business that is not subject to Maryland’s food safety regulations.', note: 'At least 10-point type.' },
	MA: { name: 'Massachusetts', text: '', note: 'Massachusetts home kitchens are permitted and inspected by the local board of health.' },
	MI: { name: 'Michigan', text: 'Made in a home kitchen that has not been inspected by the Michigan Department of Agriculture & Rural Development.', note: 'At least 11-point type.' },
	MN: { name: 'Minnesota', text: 'These products are homemade and not subject to state inspection.', note: 'Minnesota labels also show the date made and your registration number or address.' },
	MS: { name: 'Mississippi', text: 'Made in a cottage food operation that is not subject to Mississippi’s food safety regulations.', note: 'At least 10-point type.' },
	MO: { name: 'Missouri', text: 'This food was produced in a home kitchen that is not inspected by the Missouri Department of Health and Senior Services or a local health department.', note: 'Missouri doesn’t set exact words, but this is the usual wording.' },
	MT: { name: 'Montana', text: 'This food has not been licensed, permitted, certified, packaged, labeled, or inspected per any official regulations.', note: 'Montana asks you to tell buyers this; printing it on the label is an easy way to do that.' },
	NE: { name: 'Nebraska', text: 'This food was prepared in a kitchen that is not subject to regulation and inspection by the regulatory authority and may contain allergens.', note: '' },
	NV: { name: 'Nevada', text: 'MADE IN A COTTAGE FOOD OPERATION THAT IS NOT SUBJECT TO GOVERNMENT FOOD SAFETY INSPECTION', note: '' },
	NH: { name: 'New Hampshire', text: 'This product is exempt from New Hampshire licensing and inspection.', note: 'Licensed homestead operations use different wording.' },
	NJ: { name: 'New Jersey', text: 'This food is prepared pursuant to N.J.A.C. 8:24-11 in a home kitchen that has not been inspected by the Department of Health.', note: 'New Jersey labels also show your permit number and town.' },
	NM: { name: 'New Mexico', text: 'This product is home produced and is exempt from state licensing and inspection. This product may contain allergens.', note: '' },
	NY: { name: 'New York', text: 'Made in a Home Kitchen', note: 'New York doesn’t require a set sentence, but state guidance suggests this one.' },
	NC: { name: 'North Carolina', text: '', note: 'North Carolina home processors are inspected by the state.' },
	ND: { name: 'North Dakota', text: 'This product is made in a home kitchen that is not inspected by the state or local health department.', note: '' },
	OH: { name: 'Ohio', text: 'This Product is Home Produced', note: 'At least 10-point type.' },
	OK: { name: 'Oklahoma', text: 'This product was produced in a private residence that is exempt from government licensing and inspection.', note: 'At least 10-point type. A 2026 law may change this wording, so check with the Oklahoma Department of Agriculture.' },
	OR: { name: 'Oregon', text: 'This product is homemade, is not prepared in an inspected food establishment and must be stored and displayed separately if merchandised by a retailer.', note: 'Oregon labels also say whether pets live in the home, for example “Pets in home.”' },
	PA: { name: 'Pennsylvania', text: '', note: 'Pennsylvania home food processors are registered and inspected by the state.' },
	RI: { name: 'Rhode Island', text: 'Made by a Cottage Food Business Registrant that is not Subject to Routine Government Food Safety Inspection.', note: 'At least 10-point type.' },
	SC: { name: 'South Carolina', text: 'PROCESSED AND PREPARED BY A HOME-BASED FOOD PRODUCTION OPERATION THAT IS NOT SUBJECT TO SOUTH CAROLINA’S FOOD SAFETY REGULATIONS.', note: 'South Carolina asks for this in capital letters.' },
	SD: { name: 'South Dakota', text: 'This product was not produced in a commercial kitchen. It has been home-processed in a kitchen that may also process common food allergens such as tree nuts, peanuts, eggs, soy, wheat, milk, fish and crustacean shellfish.', note: 'South Dakota labels also show the date made.' },
	TN: { name: 'Tennessee', text: 'This product was produced at a private residence that is exempt from state licensing and inspection. This product may contain allergens.', note: 'Guides give different wording for Tennessee, so it’s worth confirming with the Tennessee Department of Agriculture.' },
	TX: { name: 'Texas', text: 'THIS PRODUCT WAS PRODUCED IN A PRIVATE RESIDENCE THAT IS NOT SUBJECT TO GOVERNMENTAL LICENSING OR INSPECTION.', note: '' },
	UT: { name: 'Utah', text: 'Home Produced', note: 'Registered cottage food operations print this in 12-point bold on the front. Homemade Food Act sellers use different wording.' },
	VT: { name: 'Vermont', text: 'Made in a home kitchen not inspected by the Vermont Department of Health.', note: 'At least 10-point type.' },
	VA: { name: 'Virginia', text: 'NOT FOR RESALE – PROCESSED AND PREPARED WITHOUT STATE INSPECTION.', note: 'Virginia labels also show the date processed.' },
	WA: { name: 'Washington', text: 'Made in a home kitchen that has not been subject to standard inspection criteria.', note: 'At least 11-point type, with your permit number.' },
	WV: { name: 'West Virginia', text: 'This product was made in a non-commercial kitchen that may not be subject to inspection and may contain cross-contact allergens not included in the allergen statement.', note: '' },
	WI: { name: 'Wisconsin', text: '', note: 'Many Wisconsin makers still add “This product was made in a private home not subject to state licensing or inspection.”' },
	WY: { name: 'Wyoming', text: 'This food was made in a home kitchen, is not regulated or inspected and may contain allergens.', note: '' }
};
