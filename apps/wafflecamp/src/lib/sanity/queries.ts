import { defineQuery } from "next-sanity";

export const SITE_SETTINGS_QUERY = defineQuery(
  `*[_type == "siteSettings"][0]{
    _id,
    navLinks,
    ctaButton,
    footerText,
    socialLinks
  }`,
);

export const HOME_PAGE_QUERY = defineQuery(
  `*[_type == "marketingPage" && slug.current == "home"][0]{
    _id,
    title,
    slug,
    seo,
    sections
  }`,
);

export const PAGE_BY_SLUG_QUERY = defineQuery(
  `*[_type == "marketingPage" && slug.current == $slug][0]{
    _id,
    title,
    slug,
    seo,
    sections
  }`,
);

export const EVENTS_QUERY = defineQuery(
  `*[_type == "event"] | order(date desc){
    _id,
    name,
    date,
    description,
    image
  }`,
);

export const GALLERY_QUERY = defineQuery(
  `*[_type == "galleryImage"] | order(year desc, _createdAt desc){
    _id,
    image,
    caption,
    year,
    category
  }`,
);
