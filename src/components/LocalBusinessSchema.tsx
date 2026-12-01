export default function LocalBusinessSchema() {
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name: 'Chill Mechanic',
    image: 'https://www.chillmechanic.com/logo.webp',
    telephone: '+919211970030',
    email: 'support@chillmechanic.com',
    address: {
      '@type': 'PostalAddress',
      streetAddress: 'Dharam Tower, Maidawas Rd, opposite M3M Route 65 Mall, Sector 64',
      addressLocality: 'Gurugram',
      postalCode: '122101',
      addressRegion: 'Haryana',
      addressCountry: 'IN',
    },
    geo: { '@type': 'GeoCoordinates', latitude: 28.4595, longitude: 77.0266 },
    url: 'https://www.chillmechanic.com',
    openingHours: 'Mo-Su 08:00-20:00',
    priceRange: '₹₹',
    aggregateRating: {
      '@type': 'AggregateRating',
      ratingValue: '4.8',
      reviewCount: '500',
    },
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }}
    />
  );
}
