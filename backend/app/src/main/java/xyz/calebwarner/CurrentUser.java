package xyz.calebwarner;

/** Whose private data a request is about. Controllers of private data ask only this, never how it is known. */
public interface CurrentUser {

    long id();
}
